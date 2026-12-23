// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// Compare the adapter with the unmodified, continuously running SIMD engine.
#include "../A76Full.h"
#include "../patches/OxidalPhaseDispatch.h"
#include "json.hpp"
extern "C" {
#include "nam_a2full.h"
#include "nam_a2lite.h"
}
#include <algorithm>
#include <bit>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <stdexcept>

template<class Engine, class State, class Weights>
void compare(const std::vector<float>& data, int channels, auto load, auto init,
             auto prewarm, auto process)
{
    auto dsp = nam_a2_engine::create_dsp(channels, data, 48000.0);
    auto state = std::make_unique<State>();
    auto weights = std::make_unique<Weights>();
    auto engine = std::make_unique<Engine>();
    if (load(weights.get(), data.data(), static_cast<int>(data.size())) != 0)
        throw std::runtime_error("Invalid A2 fixture");
    init(engine.get(), weights.get(), state.get());

    auto reset = [&] {
        dsp->prewarm();
        prewarm(engine.get(), 0.0f);
    };
    auto block = [&](int frames, float value, int change = -1) {
        std::vector<NAM_SAMPLE> samples(frames, value);
        if (change >= 0)
            samples[change] += 0.000001f;
        std::vector<float> expected(samples.begin(), samples.end());
        for (int i = 0; i < frames; i += 64) {
            float* out = expected.data() + i;
            const float* in = out;
            process(engine.get(), &in, &out, std::min(frames - i, 64));
        }
        auto* buffer = samples.data();
        dsp->process(&buffer, &buffer, frames);
        for (int i = 0; i < frames; ++i)
            if (!std::isfinite(samples[i]) || std::bit_cast<std::uint32_t>(float(samples[i]))
                != std::bit_cast<std::uint32_t>(expected[i]))
                throw std::runtime_error("A2 output mismatch at sample " + std::to_string(i)
                                         + " of " + std::to_string(frames));
    };
    reset();
    for (int frames : {64, 17, 96, 128, 192, 256}) {
        for (float value : {0.0f, 0.0625f}) {
            for (int i = 0; i < dsp->GetPrewarmSamples() + 1800; i += frames)
                block(frames, value);
            block(1, value);
            block(frames, value, frames == 64 ? 0 : frames - 1);
            for (int i = 0; i < dsp->GetPrewarmSamples() + 1800; i += frames)
                block(frames, value);
            reset();
            block(frames, value);
        }
    }
}

#ifdef OXIDAL_A76_FULL
static void compareA76(const std::vector<float>& data)
{
    const bool lite = data.size() == 1871;
    const auto mode = lite ? nam::a2::SlimmingMode::Lite : nam::a2::SlimmingMode::Full;
    auto baseline = nam_a2_engine::factory(mode, data);
    auto trial = oxidal_a76::factory(mode, data);
    if (trial->GetPrewarmSamples() != baseline->GetPrewarmSamples())
        throw std::runtime_error("A2 history length changed");
    double peak = 0;
    for (const int frames : {17, 64, 128, 256, 512}) {
        for (auto* dsp : {baseline.get(), trial.get()})
            dsp->ResetAndPrewarm(48000, frames);
        std::vector<NAM_SAMPLE> phrase(frames), first(frames), second(frames);
        for (int start = 0; start < 26000; start += frames) {
            for (int i = 0; i < frames; ++i) {
                int n = start + i;
                phrase[i] = n < 2600 || n >= 22000 ? 0.21 * std::sin(n * 0.057)
                          : n < 12000 ? 0.0 : 0.023;
            }
            auto* input = phrase.data();
            auto* a = first.data();
            auto* b = second.data();
            baseline->process(&input, &a, frames);
            trial->process(&input, &b, frames);
            for (int i = 0; i < frames; ++i) {
                const double error = std::abs(static_cast<double>(a[i]) - b[i]);
                if (!std::isfinite(error) || error > (lite ? 0.0 : 1e-4))
                    throw std::runtime_error("A76 signal mismatch at " + std::to_string(start + i)
                                             + " delta " + std::to_string(error));
                peak = std::max(peak, error);
            }
        }
    }
    std::cout << (lite ? "Lite" : "Full") << " max A76 delta " << peak << "\n";
}
#endif

int main(int argc, char** argv)
{
    // Both voices, with uneven phase lengths and different DC offsets.
    std::vector<std::vector<double>> inputs(4, std::vector<double>(65));
    auto outputs = inputs;
    std::vector<int> frames{64, 63};
    inputs[1].assign(65, -0.003);
    outputs[2].assign(65, 0.031);
    inputs[3][63] = 0.1; // Outside the shorter slot.
    if (!oxidal::runPhasesInline(inputs, outputs, frames, 4))
        throw std::runtime_error("Constant phases woke a worker");
    inputs[3][62] = 1e-15;
    if (oxidal::runPhasesInline(inputs, outputs, frames, 4))
        throw std::runtime_error("Voice change missed");
    inputs[3][62] = 0;
    outputs[0][63] = 1e-15;
    if (oxidal::runPhasesInline(inputs, outputs, frames, 4))
        throw std::runtime_error("Moving phase history missed");
    if (argc != 2)
        return 1;
    const auto fixture = nlohmann::json::parse(std::ifstream(argv[1]));
    const auto& models = fixture.at("config").at("submodels");
    if (models.empty())
        return 1;
    for (const auto& entry : models) {
        const auto data = entry.at("model").at("weights").get<std::vector<float>>();
#ifdef OXIDAL_A76_FULL
        compareA76(data);
#endif
        if (data.size() == 1871)
            compare<nam_a2lite_t, nam_a2lite_state_t, nam_a2lite_weights_t>(
                data, 3, nam_a2lite_load_weights, nam_a2lite_init, nam_a2lite_prewarm_constant, nam_a2lite_process);
        else
            compare<nam_a2full_t, nam_a2full_state_t, nam_a2full_weights_t>(
                data, 8, nam_a2full_load_weights, nam_a2full_init, nam_a2full_prewarm_constant, nam_a2full_process);
    }
    std::cout << models.size() << " A2 models matched continuous processing\n";
}
