// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

// Exercise the pinned pool with both nested lanes and deliberately late helpers.
#include "RtWorkerPool.h"
#include <chrono>
#include <stdexcept>
#include <thread>

using namespace std::chrono_literals;

struct Lane {
  RtWorkerPool* pool;
  std::array<std::atomic<int>, 8> calls{};
};

static void renderLane(void* ptr) {
  auto& lane = *static_cast<Lane*>(ptr);
  void* jobs[8];
  for (int i = 0; i < 8; ++i)
    jobs[i] = &lane.calls[i];
  lane.pool->forkJoin([](void* job) { ++*static_cast<std::atomic<int>*>(job); }, jobs, 8);
}

int main() {
  RtWorkerPool pool;
  for (int workers : {0, 1, 3, 1}) {
    pool.start(48000, 64, workers);
    if (workers) {
      for (int i = 0; !pool.isRunning() && i < 1000; ++i)
        std::this_thread::sleep_for(1ms);
      if (!pool.isRunning())
        throw std::runtime_error("Worker did not start");
      // Keep job zero busy until a helper has claimed job one.
      std::atomic<int> progress{};
      struct Pair { std::atomic<int>* value; bool helper; };
      Pair a{&progress, false}, b{&progress, true};
      void* pair[] = {&a, &b};
      pool.forkJoin([](void* p) {
        auto& role = *static_cast<Pair*>(p);
        if (role.helper) {
          role.value->store(1);
          std::this_thread::sleep_for(5ms);
          role.value->store(2);
        } else {
          while (role.value->load() == 0)
            std::this_thread::yield();
        }
      }, pair, 2);
      if (progress.load() != 2)
        throw std::runtime_error("Join returned before the helper");
    }
    Lane left{&pool}, right{&pool};
    void* lanes[] = {&left, &right};
    for (int i = 1; i <= 5000; ++i) {
      pool.forkJoin(renderLane, lanes, 2);
      for (auto* lane : {&left, &right})
        for (auto& count : lane->calls)
          if (count.load() != i)
            throw std::runtime_error("Skipped or repeated phase");
    }
  }
}
