# BSM+

A mod for [BSManager](https://github.com/Zagrios/bs-manager) that lets you change its
name, logo and look. BSM+ is not affiliated with BSManager or Beat Saber.

**Status: early. There is nothing to install yet.**

## Plan

- Loader that puts the mod on top of the original BSManager
- Branding presets (`branding/`)
- Automatic updates to new BSManager versions, with rollback if something breaks
- Error reports as GitHub issues (opt-in for automatic reporting), with private data
  filtered out first (`src/redact.ts`)

## Test

Needs Node 22 or newer.

    npm test

## License

GPL-3.0. BSManager is made by Zagrios and contributors.
