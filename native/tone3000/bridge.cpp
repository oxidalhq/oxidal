// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// Offline qualification bridge. See docs/native-tone3000.md.
#include "Processor.h"
#include "PresetFile.h"
#include <atomic>
#include <cmath>
#include <cstring>
#include <memory>
#include <mutex>
#include <thread>
#include "split.h"
#include "audition.h"
#include "A76Full.h"
#include "nam_a2lite.h"

#define EXPORT extern "C" __attribute__((visibility("default")))
namespace {
thread_local std::string error;
// JUCE lifecycle and every processor stay on one process owner. Multiple
// independent handles may coexist there; this is not permission to construct
// or transfer an engine onto a background/audio thread.
std::mutex ownerMutex;
std::thread::id processOwner;
void claimProcessOwner() {
  std::lock_guard<std::mutex> lock(ownerMutex);
  const auto caller = std::this_thread::get_id();
  if (processOwner != std::thread::id{} && processOwner != caller)
    throw std::runtime_error("native engines require the process owner thread");
  processOwner = caller;
}
struct PresetStaging {
  const juce::File root = juce::File(juce::SystemStats::getEnvironmentVariable("OXIDAL_QUALIFICATION_DATA", {}))
      .getChildFile("adapter-presets").getChildFile(juce::Uuid().toString());
  ~PresetStaging() { if (root.exists()) root.deleteRecursively(); }
};
// A preset staged for one load. TONE3000's own writer waits until the file is on
// the disk, which can stop a load for seconds on an SD card. This copy is read
// back at once and never kept, so write it in the same format without waiting.
void stagePreset(const juce::File& file, const juce::ValueTree& preset) {
  juce::ValueTree header(t3k::presetfile::kHeaderTag);
  header.setProperty("id", preset.getProperty("id").toString(), nullptr);
  header.setProperty("name", preset.getProperty("name").toString(), nullptr);
  juce::MemoryOutputStream identity, out;
  header.writeToStream(identity);
  out.write("T3KH", 4);
  out.writeInt(static_cast<int>(identity.getDataSize()));
  out.write(identity.getData(), identity.getDataSize());
  preset.writeToStream(out);
  if (!file.replaceWithData(out.getData(), out.getDataSize())) throw std::runtime_error("preset staging write");
}
struct Engine {
  juce::ScopedJuceInitialiser_GUI juce;
  // Destroy after the processor has joined pending loads, before JUCE shutdown.
  PresetStaging staging;
  TONE3000Processor processor;
  juce::AudioBuffer<float> audio;
  juce::MidiBuffer midi;
  juce::MemoryBlock captured;
  oxidal::SplitState split;
  std::unique_ptr<OxidalModelPreparation> preparation;
  std::thread::id owner = std::this_thread::get_id();
  // One realtime audio thread may render while the owner (JUCE message thread)
  // keeps every other call, as in a plugin host: the processor guards its chain
  // with chainMutex and keeps parameters atomic. Only process() is allowed here.
  std::atomic<std::thread::id> audioThread{};
  explicit Engine(int frames) : audio(2, frames) {}
  ~Engine() { preparation.reset(); processor.releaseResources(); }
};
Engine& engine(void* ptr) {
  if (!ptr) throw std::runtime_error("null engine");
  auto& e = *static_cast<Engine*>(ptr);
  if (e.owner != std::this_thread::get_id()) throw std::runtime_error("wrong owner thread");
  return e;
}
// Owner, or the one bound audio thread: render calls only.
Engine& renderer(void* ptr) {
  if (!ptr) throw std::runtime_error("null engine");
  auto& e = *static_cast<Engine*>(ptr);
  const auto caller = std::this_thread::get_id();
  if (e.owner != caller && e.audioThread.load(std::memory_order_acquire) != caller)
    throw std::runtime_error("wrong render thread");
  return e;
}
template<class F> int guard(F&& fn) noexcept {
  try { error.clear(); fn(); return 0; }
  catch (const std::exception& e) { error = e.what(); return -1; }
  catch (...) { error = "native exception"; return -1; }
}
void json(const juce::var& value, char* out, size_t capacity, size_t* written) {
  const auto text = juce::JSON::toString(value, true).toStdString();
  if (!out || !written || text.size() > capacity) throw std::runtime_error("JSON capacity");
  std::memcpy(out, text.data(), text.size()); *written = text.size();
}
// getChainState lane keys and the lane names Oxidal uses on its own wire, in
// signal order. Oxidal never sends upstream's laneIndex: see audition.h codes.
constexpr std::pair<const char*, const char*> kOxidalLanes[] = {
    {"chainHead", "head"}, {"chain", "left"}, {"chainRight", "right"}, {"chainTail", "tail"}};
// Development comparison only: OXIDAL_A2_ENGINE=core, read once before the
// first engine exists, keeps A2 captures on NeuralAmpModelerCore's own engine.
// Never read again, so a running model never changes engine.
std::atomic<bool> oxidalCoreA2Comparison{false};
bool a76Full = false;
void applyA2EngineChoice(bool preferA76 = false) {
  static std::once_flag once;
  std::call_once(once, [preferA76] {
    const auto choice = juce::SystemStats::getEnvironmentVariable("OXIDAL_A2_ENGINE", {});
    if (choice == "core") {
      nam_a2_engine::uninstall();
      oxidalCoreA2Comparison.store(true);
    }
#ifdef OXIDAL_A76_FULL
    else if (choice == "a76" || (choice.isEmpty() && preferA76)) {
      nam::a2::set_factory(&oxidal_a76::factory);
      a76Full = true;
    }
#else
    (void)preferA76;
#endif
  });
}
bool supportsSlim(const juce::var& runtime, const juce::String& id) {
  const auto blocks = runtime.getProperty("blocks", {});
  if (const auto* rows = blocks.getArray()) for (const auto& row : *rows)
    if (row.getProperty("blockId", {}).toString() == id)
      return static_cast<bool>(row.getProperty("loaded", false)) &&
        !static_cast<bool>(row.getProperty("modelLoading", false)) &&
        !static_cast<bool>(row.getProperty("loadFailed", false)) &&
        static_cast<bool>(row.getProperty("a2Known", false)) &&
        static_cast<bool>(row.getProperty("a2Supported", false));
  return false;
}
}
#include "warm_scenes.h"
EXPORT const char* oxidal_t3k_error() noexcept { return error.c_str(); }
// Called on the owner before loading any models. Never change the factory
// behind a running processor, even if another control client edits defaults.
EXPORT int oxidal_t3k_configure_a2(bool preferA76) noexcept {
  return guard([&] { applyA2EngineChoice(preferA76); });
}
// Read-only report of the capture engine and source pin; loads no model.
// Re-installing the engine factory is a no-op when it is already installed;
// otherwise the previous factory is put straight back.
EXPORT int oxidal_t3k_engine_info(char* out, size_t capacity, size_t* written) noexcept {
  return guard([&] {
    applyA2EngineChoice();
    bool fast = false;
    if (!oxidalCoreA2Comparison.load()) {
      auto selected = &nam_a2_engine::factory;
#ifdef OXIDAL_A76_FULL
      if (a76Full) selected = &oxidal_a76::factory;
#endif
      const auto previous = nam::a2::set_factory(selected);
      fast = previous == selected;
      if (!fast) nam::a2::set_factory(previous);
    }
    juce::DynamicObject::Ptr info = new juce::DynamicObject();
    info->setProperty("a2Engine", fast ? "nam-a2-engine" : "core");
    info->setProperty("a2Comparison", oxidalCoreA2Comparison.load());
    info->setProperty("a2InstructionSet", fast ? (a76Full ? juce::String("neon-lite+a76-full") : juce::String(nam_a2lite_instruction_set())) : juce::String());
    info->setProperty("tone3000", OXIDAL_TONE3000_TAG);
    info->setProperty("tone3000Revision", OXIDAL_TONE3000_REVISION);
    json(juce::var(info.get()), out, capacity, written);
  });
}
EXPORT int oxidal_t3k_create(double rate, int frames, void** result) noexcept {
  return guard([&] {
    if (!result || !std::isfinite(rate) || rate < 8000 || rate > 192000 || frames < 1 || frames > 2048)
      throw std::runtime_error("invalid audio configuration");
    *result = nullptr;
    applyA2EngineChoice();
    const auto root = juce::SystemStats::getEnvironmentVariable("OXIDAL_QUALIFICATION_DATA", {});
    if (root.isEmpty() || !juce::File::isAbsolutePath(root) || !juce::File(root).isDirectory())
      throw std::runtime_error("explicit existing isolated data root required");
    claimProcessOwner();
    auto e = std::make_unique<Engine>(frames);
    e->processor.setMultiCoreEnabled(false, false);
    // JUCE host contract: publish rate/block metadata before preparation and callbacks.
    e->processor.setRateAndBufferSizeDetails(rate, frames);
    e->processor.prepareToPlay(rate, frames);
    *result = e.release();
  });
}
// Owner-thread defaults affect future model loads, never browser paths/native state.
EXPORT int oxidal_t3k_defaults(void* ptr, double size, bool multiCore) noexcept {
  return guard([&] {
    if (!std::isfinite(size) || size < 0 || size > 1) throw std::runtime_error("invalid NAM default");
    auto& e=engine(ptr);
    e.processor.setMultiCoreEnabled(multiCore, false);
    // Native preferences are isolated by the mandatory patched data root.
    e.processor.setNamSlimSizeDefault(size);
  });
}
// The dispatch switch is independent of model size and saved tone state.
EXPORT int oxidal_t3k_rig_multicore(void* ptr, bool enabled) noexcept {
  return guard([&] {
    auto& processor = engine(ptr).processor;
    processor.setMultiCoreEnabled(enabled, false);
    if (processor.getMultiCoreEnabled() != enabled)
      throw std::runtime_error("Multi-core override was not applied");
  });
}
// Separate entry point preserves whole-preset ABI and prevents stale libraries
// from silently treating the new constructor arguments as the old signature.
EXPORT int oxidal_t3k_create_scene_stage(double rate, int frames, int role, void** result) noexcept {
  if (role != 1 && role != 2)
    return guard([] { throw std::runtime_error("invalid native stage role"); });
  const auto status = oxidal_t3k_create(rate, frames, result);
  if (status == 0)
    static_cast<Engine*>(*result)->processor.setOxidalProcessingRole(role == 1
        ? TONE3000Processor::OxidalProcessingRole::Amp : TONE3000Processor::OxidalProcessingRole::Cab);
  return status;
}
EXPORT int oxidal_t3k_create_stage(double rate, int frames, int role, void** result) noexcept {
  if (rate != kChainBaseSampleRate)
    return guard([] { throw std::runtime_error("split stages require the 48000 Hz chain domain"); });
  return oxidal_t3k_create_scene_stage(rate, frames, role, result);
}
EXPORT int oxidal_t3k_destroy(void* ptr) noexcept {
  return guard([&] { auto& e = engine(ptr); delete &e; });
}
// Preparation only: settle asynchronous edit holds, then restart the DSP
// clock/history at a known boundary. Asset-ready alone is not stream-ready.
EXPORT int oxidal_t3k_prepare_stream(void* ptr, unsigned int* ready) noexcept {
  return guard([&] {
    if (!ready) throw std::runtime_error("null preparation output");
    *ready = 0;
    auto& e = engine(ptr);
    if (e.preparation) {
      const auto phase = e.preparation->status()["phase"].toString();
      if (phase != "applied" && phase != "failed" && phase != "cancelled")
        throw std::runtime_error("model audition owns preparation");
      e.preparation.reset();
    }
    const auto runtime = e.processor.getStageRuntime();
    const auto blocks = runtime.getProperty("blocks", {});
    if (static_cast<bool>(runtime.getProperty("truncated", false)) || !blocks.isArray())
      throw std::runtime_error("invalid preparation catalog");
    for (const auto& block : *blocks.getArray()) {
      if (static_cast<bool>(block.getProperty("loadFailed", false)))
        throw std::runtime_error("model failed during preparation");
      if (!static_cast<bool>(block.getProperty("loaded", false)) ||
          static_cast<bool>(block.getProperty("modelLoading", false))) return;
    }
    if (e.processor.isChainEditFadeHeld()) return;
    const auto rate = e.processor.getSampleRate();
    e.processor.releaseResources();
    e.processor.resetOxidalRateBoundary();
    e.processor.prepareToPlay(rate, e.audio.getNumSamples());
    *ready = 1;
  });
}
// Read on the native owner after preparation/message pumping. This is the
// processor's reported algorithmic delay, not device or round-trip latency.
EXPORT int oxidal_t3k_latency_samples(void* ptr, unsigned int* samples) noexcept {
  return guard([&] {
    if (!samples) throw std::runtime_error("null latency output");
    const auto latency = engine(ptr).processor.getLatencySamples();
    if (latency < 0) throw std::runtime_error("invalid processor latency");
    *samples = static_cast<unsigned int>(latency);
  });
}
EXPORT int oxidal_t3k_catalog(void* ptr, char* out, size_t capacity, size_t* written) noexcept {
  return guard([&] {
    auto& e = engine(ptr); juce::Array<juce::var> rows;
    // Source-pinned tone allowlist complement; checked against the inventory.
    const juce::StringArray nonTone{"targetLoudness", "chainSoloLeft", "chainSoloRight", "calibrateInput", "inputCalibrationLevel", "osEnabled", "osFactor"};
    for (auto* raw : e.processor.juce::AudioProcessor::getParameters()) {
      auto* p = dynamic_cast<juce::RangedAudioParameter*>(raw);
      if (!p) throw std::runtime_error("unexpected non-ranged parameter");
      auto* row = new juce::DynamicObject(); const auto range = p->getNormalisableRange();
      row->setProperty("id", p->paramID); row->setProperty("minimum", range.start);
      row->setProperty("maximum", range.end); row->setProperty("interval", range.interval);
      row->setProperty("default", p->convertFrom0to1(p->getDefaultValue()));
      row->setProperty("value", p->convertFrom0to1(p->getValue()));
      row->setProperty("normalized", p->getValue());
      row->setProperty("label", p->getName(64));
      row->setProperty("display", p->getText(p->getValue(), 64));
      row->setProperty("toggle", p->isBoolean());
      row->setProperty("automatable", p->isAutomatable());
      row->setProperty("tone", !nonTone.contains(p->paramID));
      row->setProperty("machine_default", TONE3000Processor::isMachineDefaultParameter(p->paramID));
      rows.add(juce::var(row));
    }
    json(rows, out, capacity, written);
  });
}
EXPORT int oxidal_t3k_set(void* ptr, const char* id, float normalized) noexcept {
  return guard([&] {
    auto& e = engine(ptr);
    if (!id || !std::isfinite(normalized) || normalized < 0 || normalized > 1)
      throw std::runtime_error("invalid normalized parameter");
    auto* p = e.processor.parameters.getParameter(id);
    if (!p) throw std::runtime_error("unknown parameter");
    p->setValueNotifyingHost(p->convertTo0to1(p->convertFrom0to1(normalized)));
  });
}
// Only qualified block controls cross this boundary. Never forward arbitrary
// browser method names or raw chain payloads into the native processor.
EXPORT int oxidal_t3k_block_controls(void* ptr, char* out, size_t capacity, size_t* written) noexcept {
  return guard([&] {
    auto& processor = engine(ptr).processor;
    const auto state = processor.getChainState(-1);
    const auto runtime = processor.getStageRuntime();
    juce::Array<juce::var> controls;
    for (const auto& [lane, laneName] : kOxidalLanes) {
      const auto rows = state.getProperty(lane, {});
      if (const auto* blocks = rows.getArray()) for (const auto& block : *blocks) {
        if (block.getProperty("kind", {}).toString() != "tone") continue;
        const auto id = block.getProperty("blockId", {}).toString();
        if (id.isEmpty() || id.length() > 128)
          throw std::runtime_error("block catalog bounds");
        const auto params = block.getProperty("params", {});
        const auto title = block.getProperty("tone", {}).getProperty("title", "Tone").toString().substring(0, 128);
        for (const auto& name : {"enabled", "normalize", "inputGain", "outputGain", "mix", "slimSize"}) {
          const bool staged = std::strcmp(name, "slimSize") == 0;
          if (staged && !supportsSlim(runtime, id)) continue;
          const bool toggle = std::strcmp(name, "enabled") == 0 || std::strcmp(name, "normalize") == 0;
          const auto raw = params.getProperty(name, {});
          if (!(raw.isBool() || raw.isDouble() || raw.isInt())) throw std::runtime_error("invalid block readback");
          const double value = static_cast<double>(raw);
          if (!std::isfinite(value) || value < 0 || value > 1) throw std::runtime_error("invalid block readback");
          auto* row = new juce::DynamicObject();
          row->setProperty("id", "block:" + id + ":" + name);
          row->setProperty("block_id", id);
          row->setProperty("lane", laneName);
          row->setProperty("name", title);
          row->setProperty("parameter", name);
          row->setProperty("value", value);
          row->setProperty("step", toggle ? 1.0 : 0.01);
          row->setProperty("staged", staged);
          controls.add(juce::var(row));
        }
      }
    }
    json(controls, out, capacity, written);
  });
}
EXPORT int oxidal_t3k_set_block(void* ptr, const char* id, const char* parameter, float value) noexcept {
  return guard([&] {
    auto& e = engine(ptr);
    if (!id || !parameter || std::strlen(id) == 0 || std::strlen(id) > 128 || !std::isfinite(value) || value < 0 || value > 1)
      throw std::runtime_error("invalid block control");
    const juce::String name(parameter);
    if (name == "slimSize") {
      if (!supportsSlim(e.processor.getStageRuntime(), juce::String(id)))
        throw std::runtime_error("loaded block does not support model size");
      // With no audio thread bound, this owner is the only thread that renders.
      const bool playing = e.audioThread.load(std::memory_order_acquire) != std::thread::id{};
      if (!(playing ? e.processor.setBlockSlimSize(id, value)
                    : e.processor.setOxidalPreparedSlimSize(id, value)))
        throw std::runtime_error("loaded block does not support model size");
      return;
    }
    const bool toggle = name == "enabled" || name == "normalize";
    if (!(toggle || name == "inputGain" || name == "outputGain" || name == "mix") || (toggle && value != 0 && value != 1))
      throw std::runtime_error("unsupported block control or value");
    if (!e.processor.setBlockParam(id, name, value)) throw std::runtime_error("block control rejected");
  });
}
// Called once on the realtime audio thread before it renders. Unbind from the
// owner only after that thread has stopped.
EXPORT int oxidal_t3k_bind_audio_thread(void* ptr) noexcept {
  return guard([&] {
    if (!ptr) throw std::runtime_error("null engine");
    auto& e = *static_cast<Engine*>(ptr);
    const auto caller = std::this_thread::get_id();
    if (caller == e.owner) throw std::runtime_error("audio thread must differ from the owner");
    std::thread::id none{};
    if (!e.audioThread.compare_exchange_strong(none, caller) && none != caller)
      throw std::runtime_error("another audio thread is bound");
  });
}
EXPORT int oxidal_t3k_unbind_audio_thread(void* ptr) noexcept {
  return guard([&] { engine(ptr).audioThread.store(std::thread::id{}, std::memory_order_release); });
}
EXPORT int oxidal_t3k_process(void* ptr, float* left, float* right, size_t frames) noexcept {
  return guard([&] {
    auto& e = renderer(ptr);
    if (!left || !right || frames == 0 || frames > static_cast<size_t>(e.audio.getNumSamples()))
      throw std::runtime_error("invalid audio buffer");
    for (size_t i = 0; i < frames; ++i)
      if (!std::isfinite(left[i]) || !std::isfinite(right[i])) throw std::runtime_error("nonfinite input");
    e.audio.copyFrom(0, 0, left, static_cast<int>(frames));
    e.audio.copyFrom(1, 0, right, static_cast<int>(frames));
    juce::AudioBuffer<float> view(e.audio.getArrayOfWritePointers(), 2, static_cast<int>(frames));
    e.midi.clear(); e.processor.processBlock(view, e.midi);
    if (OxidalWarmScenes::failed(e.processor))
      throw std::runtime_error("An armed native scene block failed while rendering");
    for (size_t i = 0; i < frames; ++i)
      if (!std::isfinite(view.getSample(0, static_cast<int>(i))) || !std::isfinite(view.getSample(1, static_cast<int>(i))))
        throw std::runtime_error("nonfinite native output");
    std::memcpy(left, view.getReadPointer(0), frames * sizeof(float));
    std::memcpy(right, view.getReadPointer(1), frames * sizeof(float));
  });
}
EXPORT int oxidal_t3k_capture(void* ptr, unsigned char* out, size_t capacity, size_t* written) noexcept {
  return guard([&] {
    auto& e = engine(ptr); if (!written) throw std::runtime_error("missing length");
    if (!out) { e.captured.reset(); e.processor.getStateInformation(e.captured); }
    if (e.captured.getSize() > 32 * 1024 * 1024) throw std::runtime_error("state limit");
    *written = e.captured.getSize();
    if (out) { if (capacity < *written) throw std::runtime_error("state capacity"); std::memcpy(out, e.captured.getData(), *written); }
  });
}
EXPORT int oxidal_t3k_restore(void* ptr, const unsigned char* bytes, size_t length) noexcept {
  return guard([&] {
    auto& e = engine(ptr);
    if (!bytes || length < 5 || length > 32 * 1024 * 1024) throw std::runtime_error("invalid state length");
    // Only opaque states captured by this adapter are accepted by the safe Rust API.
    e.processor.setStateInformation(bytes, static_cast<int>(length));
  });
}
// Existing reference stage-session protocol, kept on the processor owner.
EXPORT int oxidal_t3k_stage_submit(void* ptr, uint64_t token, uint32_t command,
                                    const char* request, uint32_t length) noexcept {
  return guard([&] {
    const auto status = engine(ptr).processor.submitStageRequest(token, command, request, length);
    if (status < 0) throw std::runtime_error("stage submission rejected: " + std::to_string(status));
  });
}
EXPORT int oxidal_t3k_stage_read(void* ptr, uint64_t token, char* output,
                                uint32_t capacity, uint32_t* written) noexcept {
  return guard([&] {
    if (!output || !written) throw std::runtime_error("invalid stage output");
    *written = 0;
    const auto status = engine(ptr).processor.readStageResult(token, output, capacity);
    if (status < 0) throw std::runtime_error("stage read rejected: " + std::to_string(status));
    *written = static_cast<uint32_t>(status);
  });
}
EXPORT int oxidal_t3k_pump(void* ptr) noexcept {
  return guard([&] { engine(ptr); juce::MessageManager::getInstance()->runDispatchLoopUntil(1); });
}
EXPORT int oxidal_t3k_load_model(void* ptr, const char* path, char* out, size_t capacity, size_t* written) noexcept {
  return guard([&] { auto& e = engine(ptr); if (!path) throw std::runtime_error("missing model path"); json(e.processor.loadLocalTonePath(juce::File(juce::String::fromUTF8(path))), out, capacity, written); });
}
EXPORT int oxidal_t3k_runtime(void* ptr, char* out, size_t capacity, size_t* written) noexcept {
  return guard([&] { json(engine(ptr).processor.getStageRuntime(), out, capacity, written); });
}

// Offline/isolated preparation only: never invoke a whole-chain reset on PCM.
EXPORT int oxidal_t3k_reset_empty(void* ptr) noexcept {
  return guard([&] {
    auto& e = engine(ptr);
    if (e.preparation) throw std::runtime_error("create empty rig on a fresh preparation owner");
    e.processor.resetToDefault();
    const auto state = e.processor.getStageRuntime();
    const auto blocks = state.getProperty("blocks", {});
    if (!blocks.isArray() || blocks.size() != 0) throw std::runtime_error("native empty reset failed");
  });
}
// Input was structurally bounded by oxidal-presets before entering this ABI.
EXPORT int oxidal_t3k_load_preset(void* ptr, const unsigned char* bytes, size_t length) noexcept {
  return guard([&] {
    auto& e = engine(ptr);
    if (!bytes || length < 5 || length > 32 * 1024 * 1024) throw std::runtime_error("preset size");
    const auto& root = e.staging.root;
    // Remove the copy when the load ends, so a stopped worker leaves none behind.
    struct Unstage { const juce::File& root; ~Unstage() { root.deleteRecursively(); } } unstage{root};
    if (!root.createDirectory()) throw std::runtime_error("preset staging directory");
    const auto source = root.getChildFile("source.bin");
    if (!source.replaceWithData(bytes, length)) throw std::runtime_error("preset staging write");
    auto tree = t3k::presetfile::read(source);
    if (!tree.isValid()) throw std::runtime_error("native preset parse failed");
    // Staging identity is never the imported/provider identity, and never leaves this cache.
    tree.setProperty("id", "oxidal-input", nullptr);
    stagePreset(root.getChildFile("input.t3kpreset"), tree);
    e.processor.setPresetStoreForTesting(root);
    // Oxidal's preset load is synchronous: the caller waits for the models and
    // then reads the chain back. TONE3000 0.0.14 instead stages a load on a
    // processor that rendered audio in the last 150 ms and splices it in on a
    // later message-loop pump. Never into an engine a realtime audio thread is
    // bound to: those switch through prepared sessions, not loads. An engine
    // that rendered only on its owner thread (offline editing, measurement)
    // loads as a non-realtime render, which upstream applies at once.
    if (e.audioThread.load(std::memory_order_acquire) != std::thread::id{})
      throw std::runtime_error("Load a native preset into a stopped engine");
    const bool wasNonRealtime = e.processor.isNonRealtime();
    e.processor.setNonRealtime(true);
    const bool loaded = e.processor.loadPreset("user:oxidal-input");
    e.processor.setNonRealtime(wasNonRealtime);
    if (!loaded) throw std::runtime_error("native preset load failed");
    if (e.processor.oxidalPresetStaging()) throw std::runtime_error("native preset load did not complete");
  });
}
EXPORT int oxidal_t3k_save_preset(void* ptr, const char* name, unsigned char* out, size_t capacity, size_t* written) noexcept {
  return guard([&] {
    auto& e = engine(ptr);
    if (!written || !name || juce::String::fromUTF8(name).trim().isEmpty()) throw std::runtime_error("preset name required");
    if (!out) {
      // New empty scratch store prevents upstream's same-name overwrite rule from touching originals.
      const auto base = juce::File(juce::SystemStats::getEnvironmentVariable("OXIDAL_QUALIFICATION_DATA", {})).getChildFile("adapter-export");
      const auto root = base.getChildFile(juce::Uuid().toString());
      if (!root.createDirectory()) throw std::runtime_error("export staging directory");
      e.processor.setPresetStoreForTesting(root);
      const auto result = e.processor.savePreset(juce::String::fromUTF8(name));
      if (result.isVoid()) throw std::runtime_error("native preset save failed");
      const auto files = root.findChildFiles(juce::File::findFiles, false, "*.t3kpreset");
      if (files.size() != 1) throw std::runtime_error("native preset save ambiguous");
      auto tree = t3k::presetfile::read(files[0]);
      tree.setProperty("id", "oxidal-" + juce::Uuid().toString(), nullptr);
      e.captured.reset();
      if (!t3k::presetfile::write(files[0], tree) || !files[0].loadFileAsData(e.captured)) throw std::runtime_error("export read failed");
      if (!root.deleteRecursively()) throw std::runtime_error("export staging cleanup failed");
    }
    *written = e.captured.getSize();
    if (*written == 0 || *written > 32 * 1024 * 1024) throw std::runtime_error("preset size limit");
    if (out) {
      if (capacity < *written) throw std::runtime_error("preset capacity");
      std::memcpy(out, e.captured.getData(), *written);
    }
  });
}

static int split_native(void* ptr, const char* amp, const char* cab, bool confirmAmp, bool externalPitch,
                        bool scene5, char* out, size_t capacity, size_t* written) noexcept {
  return guard([&] {
    auto& e = engine(ptr);
    if (!amp || !cab) throw std::runtime_error("Missing stage identity");
    // Prepare both states before publishing either; this never changes the playing/source processor.
    auto candidate = oxidal::partition(e.processor, amp, cab, confirmAmp, externalPitch, scene5);
    json(candidate.pitch, out, capacity, written);
    e.split = std::move(candidate);
  });
}
EXPORT int oxidal_t3k_split(void* ptr, const char* amp, const char* cab, bool confirmAmp, bool externalPitch,
                            char* out, size_t capacity, size_t* written) noexcept {
  return split_native(ptr, amp, cab, confirmAmp, externalPitch, false, out, capacity, written);
}

EXPORT int oxidal_t3k_split_scene5(void* ptr, const char* amp, const char* cab,
                                   char* out, size_t capacity, size_t* written) noexcept {
  return split_native(ptr, amp, cab, true, false, true, out, capacity, written);
}

EXPORT int oxidal_t3k_split_state(void* ptr, int stage, unsigned char* out, size_t capacity, size_t* written) noexcept {
  return guard([&] {
    auto& e = engine(ptr);
    if (!written || (stage != 0 && stage != 1)) throw std::runtime_error("Invalid stage request");
    const auto& state = stage == 0 ? e.split.amp : e.split.cab;
    if (state.isEmpty()) throw std::runtime_error("No prepared split");
    *written = state.getSize();
    if (out) {
      if (capacity < *written) throw std::runtime_error("Stage capacity");
      std::memcpy(out, state.getData(), *written);
    }
  });
}

// Immediate owner-thread EQ setter. No dispatcher wait on the audio owner.
EXPORT int oxidal_t3k_eq(void* ptr, const char* id, int kind, int index, int value, const char* band) noexcept {
  return guard([&] {
    auto& p = engine(ptr).processor;
    if (!id || !*id || std::strlen(id)>128) throw std::runtime_error("Invalid EQ target");
    bool applied = false;
    if (kind==0 && (value==0 || value==1)) applied=p.setBlockEqEnabled(id,value!=0);
    else if (kind==1 && (value==0 || value==1)) applied=p.setBlockEqPre(id,value!=0);
    else if (kind==2 && index>=0 && index<6 && band && std::strlen(band)<=256)
      applied=p.setBlockEqBand(id,index,juce::JSON::parse(juce::String::fromUTF8(band)));
    else if (kind==3) applied=p.resetBlockEq(id);
    if (!applied) throw std::runtime_error("Missing target or rejected EQ edit");
  });
}

EXPORT int oxidal_t3k_input_mode(void* ptr, int mode) noexcept {
  return guard([&] {
    if (mode < 0 || mode > 3) throw std::runtime_error("Invalid input mode");
    engine(ptr).processor.setInputMode(static_cast<TONE3000Processor::InputMode>(mode));
  });
}
EXPORT int oxidal_t3k_chain(void* ptr, char* out, size_t capacity, size_t* written) noexcept {
  return guard([&] { json(OxidalModelPreparation::chain(engine(ptr).processor), out, capacity, written); });
}

EXPORT int oxidal_t3k_copy_block(void* ptr, const char* id) noexcept {
  return guard([&] { if (!id || std::strlen(id)>128 || !engine(ptr).processor.copyChainBlock(id)) throw std::runtime_error("Missing or stale block to copy"); });
}
EXPORT int oxidal_t3k_remove_block(void* ptr, const char* id) noexcept {
  return guard([&] {
    auto& p = engine(ptr).processor;
    if (!id || !*id || std::strlen(id) > 128 || !p.removeChainBlock(id))
      throw std::runtime_error("Missing, stale or non-removable block");
  });
}

// Control-owner operations; Rust owns rollback and latency admission. Not callback-safe.
EXPORT int oxidal_t3k_structure(void* ptr, const char* request) noexcept {
  return guard([&] {
    if (!request || std::strlen(request) > 262144) throw std::runtime_error("Invalid structural request");
    auto edit = juce::JSON::parse(juce::String::fromUTF8(request));
    if (!edit.isObject()) throw std::runtime_error("Invalid structural edit");
    auto& p = engine(ptr).processor;
    const auto kind = edit["kind"].toString();
    if (kind == "ir_stereo") {
      const auto id = edit["block_id"].toString();
      if (id.isEmpty() || id.length() > 128 || !edit["enabled"].isBool() ||
          !p.setBlockIrStereo(id.toStdString(), static_cast<bool>(edit["enabled"])))
        throw std::runtime_error("Cannot change stereo playback for this IR");
      return;
    }
    if (kind == "stereo") {
      if (!edit["enabled"].isBool()) throw std::runtime_error("Invalid stereo mode");
      p.setStereoMode(static_cast<bool>(edit["enabled"]));
      return;
    }
    if (kind == "reset") { p.resetToDefault(); return; }
    if (kind == "swap") { if (!p.swapChains()) throw std::runtime_error("Stereo chains required"); return; }
    if (kind == "spread_placement") {
      if (!edit["before_chain"].isBool()) throw std::runtime_error("Invalid Spread placement");
      // Stored in any chain mode; heard only when the rig plays one chain
      // (upstream resolveBusImage). One undo step; rebuilds under the mute.
      p.setSpreadPre(static_cast<bool>(edit["before_chain"]));
      return;
    }
    // Lanes by upstream name. Moves, duplicates and pastes reach a shared lane
    // only while it is live; this sprint never creates or removes routing.
    const auto side = edit["lane"].toString();
    if (side != "left" && side != "right" && side != "head" && side != "tail")
      throw std::runtime_error("Invalid lane");
    if (kind == "reorder") {
      const auto* ids = edit["block_ids"].getArray();
      if (!ids || ids->isEmpty()) throw std::runtime_error("Invalid block order");
      std::vector<std::string> order;
      for (const auto& id : *ids) {
        if (!id.isString() || id.toString().isEmpty() || id.toString().getNumBytesAsUTF8() > 128)
          throw std::runtime_error("Invalid block identity");
        order.push_back(id.toString().toStdString());
      }
      if (!p.reorderChainBlocks(order)) throw std::runtime_error("Order must contain every block in one lane exactly once");
      return;
    }
    if (kind == "paste") {
      const auto index=edit["index"];
      if ((!index.isInt() && !index.isInt64()) || static_cast<juce::int64>(index)<0 || static_cast<juce::int64>(index)>2147483647 || p.pasteChainBlock(side,static_cast<int>(index)).empty())
        throw std::runtime_error("Clipboard cannot be pasted here");
      return;
    }
    const auto id = edit["block_id"].toString();
    const auto index = edit["index"];
    if (!edit["block_id"].isString() || id.isEmpty() || id.getNumBytesAsUTF8() > 128
        || (!index.isInt() && !index.isInt64()) || static_cast<juce::int64>(index) < 0
        || static_cast<juce::int64>(index) > 2147483647)
      throw std::runtime_error("Invalid structural target");
    if (kind == "move") {
      if (!p.moveBlockToChain(id.toStdString(), side, static_cast<int>(index)))
        throw std::runtime_error("Block cannot move to this lane");
    } else if (kind == "duplicate") {
      if (p.duplicateChainBlock(id.toStdString(), side, static_cast<int>(index)).empty())
        throw std::runtime_error("Block cannot be duplicated here");
    } else throw std::runtime_error("Unknown structural edit");
  });
}

EXPORT int oxidal_t3k_prepare_model(void* ptr, const char* target, const char* path, const char* metadata) noexcept {
  return guard([&] {
    auto& e = engine(ptr);
    if (!target || !path || !metadata || std::strlen(metadata) > 32768) throw std::runtime_error("invalid preparation input");
    if (e.preparation && !e.preparation->finishedPreparing()) throw std::runtime_error("previous model still preparing");
    e.preparation.reset();
    e.preparation = std::make_unique<OxidalModelPreparation>(e.processor, target, juce::File(juce::String::fromUTF8(path)), juce::JSON::parse(juce::String::fromUTF8(metadata)));
  });
}
EXPORT int oxidal_t3k_prepare_collection(void* ptr, const char* target, const char* metadata, const char* files) noexcept {
  return guard([&] {
    auto& e=engine(ptr);
    if(!target || !metadata || !files || std::strlen(metadata)>32768 || std::strlen(files)>262144)
      throw std::runtime_error("invalid collection preparation");
    if(e.preparation && !e.preparation->finishedPreparing())throw std::runtime_error("previous model still preparing");
    e.preparation.reset();
    e.preparation=std::make_unique<OxidalModelPreparation>(e.processor,target,juce::File(),
      juce::JSON::parse(juce::String::fromUTF8(metadata)),juce::JSON::parse(juce::String::fromUTF8(files)));
  });
}
EXPORT int oxidal_t3k_select_local(void* ptr,const char* target,int model) noexcept {
  return guard([&] {
    auto& e=engine(ptr);
    if(!target || std::strlen(target)>128)throw std::runtime_error("invalid local model target");
    if(e.preparation && !e.preparation->finishedPreparing())throw std::runtime_error("previous model still preparing");
    e.preparation.reset();
    e.preparation=OxidalModelPreparation::selected(e.processor,target,model);
  });
}
EXPORT int oxidal_t3k_preparation(void* ptr, int action, char* out, size_t capacity, size_t* written) noexcept {
  return guard([&] {
    auto& e = engine(ptr);
    if (!e.preparation || action < 0 || action > 2) throw std::runtime_error("no model preparation");
    if (action == 1) e.preparation->commit();
    if (action == 2) e.preparation->cancel();
    json(e.preparation->status(), out, capacity, written);
  });
}

EXPORT int oxidal_t3k_restore_slot(void* ptr, const char* target, int lane, int index) noexcept {
  return guard([&] {
    auto& e = engine(ptr);
    if (!target || (e.preparation && !e.preparation->finishedPreparing())) throw std::runtime_error("replay preparation busy");
    OxidalModelPreparation::restoreSlot(e.processor, target, lane, index);
  });
}

EXPORT int oxidal_t3k_refresh_metadata(void* ptr,const char* target,const char* metadata) noexcept {
 return guard([&] {
  auto& p=engine(ptr).processor;
  if(!target || !metadata || std::strlen(target)>128 || std::strlen(metadata)>32768)
    throw std::runtime_error("Invalid metadata refresh");
  const auto fresh=juce::JSON::parse(juce::String::fromUTF8(metadata));
  const auto state=p.getChainState(-1);bool found=false;
  for(const auto& [lane,laneName]:kOxidalLanes)if(const auto* blocks=state[lane].getArray())for(const auto& block:*blocks)
    if(block["blockId"].toString()==target && block["kind"].toString()=="tone") {
      const auto tone=block["tone"];
      if(static_cast<bool>(tone["local"]) || static_cast<int>(tone["id"])!=static_cast<int>(fresh["id"]) || tone["format"].toString()!=fresh["format"].toString())
        throw std::runtime_error("Tone metadata identity or format changed");
      found=true;
    }
  if(!found)throw std::runtime_error("Metadata target is missing");
  // Upstream retains each block's stored model list/cache and only refreshes metadata.
  p.refreshToneMetadata(juce::JSON::toString(fresh));
 });
}
EXPORT int oxidal_t3k_block_levels(void* ptr, const char* id, float* left, float* right) noexcept {
  return guard([&] {
    if (!id || !*id || std::strlen(id) > 128 || !left || !right)
      throw std::runtime_error("Invalid block meter request");
    const auto levels = engine(ptr).processor.getMeterLevels();
    const auto channels = levels["blocks"][juce::Identifier(id)]["outLR"];
    if (!channels.isArray() || channels.size() != 2)
      throw std::runtime_error("Block has no output meter");
    *left = static_cast<float>(channels[0]);
    *right = static_cast<float>(channels[1]);
  });
}
EXPORT int oxidal_t3k_spectrum(void* ptr,const char* id,int mode,char* out,size_t capacity,size_t* written) noexcept {
 return guard([&] {
  auto& p=engine(ptr).processor;
  if(!id || !*id || std::strlen(id)>128 || mode < -1 || mode > 1)throw std::runtime_error("Invalid spectrum request");
  if(mode>=0) {
    if(!p.setBlockSpectrumEnabled(id,mode==1))throw std::runtime_error("Spectrum target is missing");
    if(mode==1) {p.disableAllBlockSpectrums();p.setBlockSpectrumEnabled(id,true);}
  }
  const auto bins=p.getBlockSpectrum(id);
  if(!bins.isArray() || bins.getArray()->size()!=64)throw std::runtime_error("Spectrum target is missing");
  json(bins,out,capacity,written);
 });
}
EXPORT int oxidal_t3k_utility(void* ptr, unsigned action, char* out, size_t capacity, size_t* written) noexcept {
 return guard([&]{auto& p=engine(ptr).processor;
  switch(action) {
   case 0: json(p.getTunerReading(),out,capacity,written);return;
   case 1:p.setTunerEnabled(true);break;
   case 2:p.setTunerEnabled(false);break;
   case 3:p.startAutoBalance();break;
   case 4:json(p.pollAutoBalance(),out,capacity,written);return;
   case 5:p.cancelAutoBalance();break;
   case 6:p.startAutoOffset();break;
   case 7:json(p.pollAutoOffset(),out,capacity,written);return;
   case 8:p.cancelAutoOffset();break;
   default:throw std::runtime_error("Unknown native utility");
  }
  json(juce::var(new juce::DynamicObject()),out,capacity,written);
 });
}
