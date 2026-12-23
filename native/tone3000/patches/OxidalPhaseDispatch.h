// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

#pragma once
#include <algorithm>
#include <cstddef>
#include <vector>

namespace oxidal {
// A settled A2 phase costs less than waking a helper. This is a scheduling
// hint only. The serial path still advances every model, including a model
// with delayed activity after a constant block. Never reuse its output here.
inline bool runPhasesInline(const std::vector<std::vector<double>>& inputs,
                            const std::vector<std::vector<double>>& outputs,
                            const std::vector<int>& frames, int jobs)
{
    for (int i = 0; i < jobs; ++i) {
        const auto slot = static_cast<std::size_t>(i);
        const int n = frames[slot % frames.size()];
        if (n < 2)
            return false;
        const auto flat = [n](const auto& block) {
            return std::all_of(block.begin() + 1, block.begin() + n,
                               [first = block[0]](double x) { return x == first; });
        };
        if (!flat(inputs[slot]) || !flat(outputs[slot]))
            return false;
    }
    return true;
}
}
