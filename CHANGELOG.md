# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-09

### Added

- Viessmann boilers read in local through vcontrold (Optolink): outdoor,
  boiler, supply and hot water temperatures, burner on/off, burner hours and
  starts, operating mode, hot water and room setpoints, found under their
  usual `vito.xml` names.
- Extra read commands of the `vito.xml` as features, typed by their first
  answer.
- Hot water (10 to 60 °C) and room (10 to 30 °C) setpoints writable from
  Gladys once allowed in the configuration (off by default), read back after
  each write.
- Dashboard widget "Boiler", with hot water setpoint −1 / +1 °C buttons.
- Scene triggers "Boiler unreachable" (vcontrold or Optolink) and "Boiler
  readable again"; scene action "Read a boiler value".
- Actions "Test the connection" and "List the commands".
- English, French, German and Spanish texts and documentation.

[Unreleased]: https://github.com/guim31/gladys-vcontrold/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-vcontrold/releases/tag/v1.0.0
