# SPDX-FileCopyrightText: 2026 Richard Sentino
# SPDX-License-Identifier: AGPL-3.0-only
# Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

cmake_minimum_required(VERSION 3.22)
project(OxidalHoldLV2 VERSION 1.12.0 LANGUAGES CXX)
include(CTest)

# Oxidal Hold: an original spectral sustain effect. Needs only the LV2 headers.
# @see docs/native-hold.md
set(OXIDAL_HOLD_LV2_INSTALL_DIR "lib/lv2" CACHE PATH "LV2 bundle directory (relative to CMAKE_INSTALL_PREFIX unless absolute)")
find_path(LV2_INCLUDE_DIR lv2/core/lv2.h REQUIRED)
function(configure_hold_target target)
    target_compile_features(${target} PRIVATE cxx_std_20)
    target_include_directories(${target} PRIVATE "${LV2_INCLUDE_DIR}")
    set_property(TARGET ${target} PROPERTY POSITION_INDEPENDENT_CODE ON)
    if(CMAKE_CXX_COMPILER_ID MATCHES "Clang|GNU")
        target_compile_options(${target} PRIVATE -Wall -Wextra -Werror -fno-fast-math -fvisibility=hidden)
    endif()
endfunction()
add_library(oxidal_hold MODULE OxidalHold.cpp)
configure_hold_target(oxidal_hold)
set(bundle "${CMAKE_CURRENT_BINARY_DIR}/oxidal-hold.lv2")
set_target_properties(oxidal_hold PROPERTIES PREFIX "" SUFFIX ".so" LIBRARY_OUTPUT_DIRECTORY "${bundle}")
file(MAKE_DIRECTORY "${bundle}")
foreach(file manifest.ttl hold.ttl NOTICE LICENSE REFERENCES.md)
    configure_file("${file}" "${bundle}/${file}" COPYONLY)
endforeach()
install(TARGETS oxidal_hold LIBRARY DESTINATION "${OXIDAL_HOLD_LV2_INSTALL_DIR}/oxidal-hold.lv2")
install(FILES manifest.ttl hold.ttl NOTICE LICENSE REFERENCES.md DESTINATION "${OXIDAL_HOLD_LV2_INSTALL_DIR}/oxidal-hold.lv2")

if(BUILD_TESTING)
    add_executable(hold_test tests/HoldTest.cpp OxidalHold.cpp)
    configure_hold_target(hold_test)
    add_test(NAME hold-sustain-release-stereo COMMAND hold_test)
endif()
