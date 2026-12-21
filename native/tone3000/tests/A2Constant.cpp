// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// Compare the adapter with the unmodified, continuously running SIMD engine.
#include "a2_engine_dsp.h"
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

int main(int argc, char** argv)
{
    if (argc != 2)
        return 1;
    const auto fixture = nlohmann::json::parse(std::ifstream(argv[1]));
    const auto& models = fixture.at("config").at("submodels");
    if (models.empty())
        return 1;
    for (const auto& entry : models) {
        const auto data = entry.at("model").at("weights").get<std::vector<float>>();
        if (data.size() == 1871)
            compare<nam_a2lite_t, nam_a2lite_state_t, nam_a2lite_weights_t>(
                data, 3, nam_a2lite_load_weights, nam_a2lite_init, nam_a2lite_prewarm_constant, nam_a2lite_process);
        else
            compare<nam_a2full_t, nam_a2full_state_t, nam_a2full_weights_t>(
                data, 8, nam_a2full_load_weights, nam_a2full_init, nam_a2full_prewarm_constant, nam_a2full_process);
    }
    std::cout << models.size() << " A2 models matched continuous processing\n";
}
