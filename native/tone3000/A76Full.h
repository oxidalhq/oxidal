// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

#pragma once
#include "a2_engine_install.h"

#ifdef OXIDAL_A76_FULL
namespace oxidal_a76 {
// The pinned adapter is also compiled against the Cortex-A76 Full kernel.
std::unique_ptr<nam::DSP> create_dsp(int, const std::vector<float>&, double);

inline std::unique_ptr<nam::DSP> factory(nam::a2::SlimmingMode mode, const std::vector<float>& weights)
{
    if (mode == nam::a2::SlimmingMode::Lite)
        return nam_a2_engine::factory(mode, weights);
    return create_dsp(8, weights, nam::a2::kSampleRate);
}
}
#endif
