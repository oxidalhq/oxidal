# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

cmake_minimum_required(VERSION 3.24)
project(OxidalTone3000 LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
if(NOT APPLE AND NOT CMAKE_SYSTEM_NAME STREQUAL "Linux")
  message(FATAL_ERROR "Native qualification supports macOS and Linux")
endif()
if(NOT TONE3000_SOURCE)
  message(FATAL_ERROR "Use the repository native build command to supply verified dependencies")
endif()
add_subdirectory("${TONE3000_SOURCE}/libs/juce" "${CMAKE_BINARY_DIR}/juce" EXCLUDE_FROM_ALL)
set(NAM_SRC "${TONE3000_SOURCE}/plugin/NeuralAmpModelerCore/NAM")
# A2-Lite and A2-Full captures run on nam-a2-engine's simd engine (NEON on
# AArch64, SSE2/AVX/AVX2 chosen at run time on x86-64). NamA2Engine.cpp
# registers it with NeuralAmpModelerCore before any model loads. It is part of
# the NAM archive, which is linked whole, so the registration cannot be
# dropped; without it A2 captures silently stay on core's slower engine, and
# the adapter's engine report (oxidal_t3k_engine_info) says so. No
# -ffast-math or -mcpu flags are needed for the standard engines.
set(NAM_A2_ENGINE "${TONE3000_SOURCE}/plugin/nam-a2-engine")
add_library(NAM STATIC
  ${NAM_SRC}/activations.cpp ${NAM_SRC}/conv1d.cpp ${NAM_SRC}/container.cpp
  ${NAM_SRC}/convnet.cpp ${NAM_SRC}/dsp.cpp ${NAM_SRC}/get_dsp.cpp
  ${NAM_SRC}/linear.cpp ${NAM_SRC}/lstm.cpp ${NAM_SRC}/nam_file.cpp ${NAM_SRC}/ring_buffer.cpp
  ${NAM_SRC}/sequential.cpp ${NAM_SRC}/standard/a2/model.cpp ${NAM_SRC}/util.cpp
  ${NAM_SRC}/wav.cpp ${NAM_SRC}/wavenet/model.cpp ${NAM_SRC}/wavenet/slimmable.cpp
  ${NAM_A2_ENGINE}/engines/simd/a2lite/nam_a2lite.c
  ${NAM_A2_ENGINE}/engines/simd/a2full/nam_a2full.c
  ${NAM_A2_ENGINE}/adapters/nam-core/a2_engine_dsp.cpp
  "${TONE3000_SOURCE}/plugin/src/NamA2Engine.cpp")
target_include_directories(NAM PUBLIC
  "${TONE3000_SOURCE}/plugin/NeuralAmpModelerCore"
  "${TONE3000_SOURCE}/plugin/NeuralAmpModelerCore/Dependencies/eigen"
  "${TONE3000_SOURCE}/plugin/NeuralAmpModelerCore/Dependencies/nlohmann"
  "${NAM_A2_ENGINE}/engines/simd/a2lite" "${NAM_A2_ENGINE}/engines/simd/a2full"
  "${NAM_A2_ENGINE}/adapters/nam-core")
target_compile_definitions(NAM PUBLIC NAM_ENABLE_A2_FAST)
set_target_properties(NAM PROPERTIES C_VISIBILITY_PRESET hidden CXX_VISIBILITY_PRESET hidden
  VISIBILITY_INLINES_HIDDEN TRUE)
if(CMAKE_CXX_COMPILER_ID STREQUAL "GNU")
  target_compile_options(NAM PRIVATE -fno-gnu-unique)
endif()
# Keep both implementations in the same binary for matched comparisons.
# The A76 state has a different layout. Isolate the C symbols and the C++
# adapter, and compile each adapter against its own matching Full header.
if(CMAKE_SYSTEM_NAME STREQUAL "Linux" AND CMAKE_SYSTEM_PROCESSOR MATCHES "^(aarch64|arm64)$")
  add_library(oxidal_a76 OBJECT
    ${NAM_A2_ENGINE}/engines/cortex-a76/a2full/nam_a2full.c
    ${NAM_A2_ENGINE}/adapters/nam-core/a2_engine_dsp.cpp)
  target_include_directories(oxidal_a76 PRIVATE
    "${NAM_A2_ENGINE}/engines/cortex-a76/a2full"
    "${NAM_A2_ENGINE}/engines/simd/a2lite"
    "${TONE3000_SOURCE}/plugin/NeuralAmpModelerCore"
    "${TONE3000_SOURCE}/plugin/NeuralAmpModelerCore/Dependencies/eigen"
    "${TONE3000_SOURCE}/plugin/NeuralAmpModelerCore/Dependencies/nlohmann")
  target_compile_definitions(oxidal_a76 PRIVATE NAM_ENABLE_A2_FAST
    NAM_A2FULL_BLOCK_HINT=64 NAM_A2FULL_MAX_BUFFER_SIZE=64 nam_a2_engine=oxidal_a76)
  foreach(symbol t state_t weights_t init reset set_weights prewarm process load_weights)
    target_compile_definitions(oxidal_a76 PRIVATE nam_a2full_${symbol}=oxidal_a76_${symbol})
  endforeach()
  target_compile_options(oxidal_a76 PRIVATE "$<$<COMPILE_LANGUAGE:C>:-mtune=cortex-a76>")
  set_target_properties(oxidal_a76 PROPERTIES C_VISIBILITY_PRESET hidden
    CXX_VISIBILITY_PRESET hidden VISIBILITY_INLINES_HIDDEN TRUE)
  target_sources(NAM PRIVATE $<TARGET_OBJECTS:oxidal_a76>)
  set_source_files_properties(bridge.cpp tests/A2Constant.cpp
    PROPERTIES COMPILE_DEFINITIONS OXIDAL_A76_FULL)
endif()

set(PROCESSOR_SOURCES AppData AutoOffset BlockEq BlockSpectrum LegacyParamIds MidiMapper NamEngine
  PresetFile PresetManager Processor ProcessorChain ProcessorHistory ProcessorModelLoader
  ProcessorPresets ProcessorState Spread StandaloneStateAutosave PitchShift StereoOffset
  TunerDetector ContentHash Tone3000StageSession)
add_library(oxidal_tone3000 SHARED bridge.cpp)
foreach(name IN LISTS PROCESSOR_SOURCES)
  target_sources(oxidal_tone3000 PRIVATE "${TONE3000_SOURCE}/plugin/src/${name}.cpp")
endforeach()
target_include_directories(oxidal_tone3000 PRIVATE
  "${TONE3000_SOURCE}/plugin/include"
  "${NAM_A2_ENGINE}/adapters/nam-core"
  "${TONE3000_SOURCE}/plugin/AudioDSPTools"
  "${TONE3000_SOURCE}/plugin/AudioDSPTools/dsp/ResamplingContainer/Dependencies"
  "${TONE3000_SOURCE}/plugin/NeuralAmpModelerCore"
  "${TONE3000_SOURCE}/plugin/NeuralAmpModelerCore/Dependencies/eigen"
  "${TONE3000_SOURCE}/plugin/NeuralAmpModelerCore/Dependencies/nlohmann")
target_compile_definitions(oxidal_tone3000 PRIVATE HEADLESS=1 JUCE_WEB_BROWSER=0
  JUCE_USE_WEBP=0 JUCE_USE_CURL=0 JUCE_MODAL_LOOPS_PERMITTED=1 NAM_ENABLE_A2_FAST)
file(READ "${CMAKE_CURRENT_SOURCE_DIR}/sources.json" OXIDAL_SOURCES)
string(JSON OXIDAL_TONE3000_REVISION GET "${OXIDAL_SOURCES}" tone3000 revision)
string(JSON OXIDAL_TONE3000_TAG GET "${OXIDAL_SOURCES}" tone3000 tag)
target_compile_definitions(oxidal_tone3000 PRIVATE
  OXIDAL_TONE3000_REVISION="${OXIDAL_TONE3000_REVISION}" OXIDAL_TONE3000_TAG="${OXIDAL_TONE3000_TAG}")
target_compile_options(oxidal_tone3000 PRIVATE -fsigned-char)
target_link_libraries(oxidal_tone3000 PRIVATE juce::juce_dsp juce::juce_audio_formats
  juce::juce_audio_processors "$<LINK_LIBRARY:WHOLE_ARCHIVE,NAM>"
  juce::juce_recommended_config_flags)
add_dependencies(oxidal_tone3000 NAM)
set_target_properties(oxidal_tone3000 PROPERTIES CXX_VISIBILITY_PRESET hidden VISIBILITY_INLINES_HIDDEN TRUE)

include(CTest)
if(BUILD_TESTING)
  add_executable(worker_join_test tests/WorkerJoin.cpp)
  target_include_directories(worker_join_test PRIVATE "${TONE3000_SOURCE}/plugin/include")
  target_compile_definitions(worker_join_test PRIVATE
    JUCE_GLOBAL_MODULE_SETTINGS_INCLUDED=1 JUCE_USE_CURL=0 JUCE_WEB_BROWSER=0)
  target_link_libraries(worker_join_test PRIVATE juce::juce_audio_basics)
  add_test(NAME worker-join COMMAND worker_join_test)
  set_tests_properties(worker-join PROPERTIES TIMEOUT 30)
  add_executable(a2_constant_test tests/A2Constant.cpp)
  target_link_libraries(a2_constant_test PRIVATE NAM)
  add_test(NAME a2-constant-equivalence COMMAND a2_constant_test
    "${TONE3000_SOURCE}/test/files/a2-amp-test.nam")
  find_package(Python3 REQUIRED COMPONENTS Interpreter)
  execute_process(COMMAND "${Python3_EXECUTABLE}"
    "${CMAKE_CURRENT_SOURCE_DIR}/tests/convolution_reference.py"
    "${TONE3000_SOURCE}/libs/juce" "${CMAKE_CURRENT_BINARY_DIR}/convolution-engines.h"
    COMMAND_ERROR_IS_FATAL ANY)
  add_executable(convolution_schedule_test tests/ConvolutionSchedule.cpp)
  target_include_directories(convolution_schedule_test PRIVATE "${CMAKE_CURRENT_BINARY_DIR}")
  target_compile_definitions(convolution_schedule_test PRIVATE
    JUCE_GLOBAL_MODULE_SETTINGS_INCLUDED=1 JUCE_USE_CURL=0 JUCE_WEB_BROWSER=0)
  target_link_libraries(convolution_schedule_test PRIVATE juce::juce_dsp)
  add_test(NAME convolution-schedule-equivalence COMMAND convolution_schedule_test)
endif()
