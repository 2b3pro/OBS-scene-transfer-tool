# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

OBS Scene Collection Transfer is a client-side web tool for merging and managing OBS (Open Broadcaster Software) scene collections. It allows users to transfer scenes and sources between two JSON collection files with automatic dependency resolution and conflict handling.

## Running the Application

No build step required. Open `index.html` directly in a browser or serve with any static file server:
```bash
npx serve .
# or
python3 -m http.server
```

## Architecture

This is a vanilla JavaScript SPA with two files:
- **index.html** - UI structure, Tailwind CSS config (via CDN), and custom styles
- **app.js** - All application logic in a single `app` object

### State Management (app.js)

The `app.state` object holds:
- `A` / `B` - Collection data (raw JSON, parsed scenes/sources, filter strings)
- `selections` - Selected scenes, sources, target scene, and expanded groups

### Key Methods

- `processData(side)` - Parses OBS JSON into separate scenes and sources arrays; scenes have `id='scene'`
- `transferToB()` - Entry point for transfer; builds queue with `findDependencies()` recursive resolution
- `checkConflict()` / `resolveConflict()` - Detects UUID and name collisions, handles skip/overwrite/rename/relink
- `renderSourceList(side)` - Renders sources with hierarchical group expansion support
- `injectIntoTargetScene()` - Adds sources directly to a target scene in Collection B

### OBS JSON Structure

Sources are stored in `data.sources[]` array. Scenes are sources with `id='scene'`. Groups have `id='group'`. Scene ordering is in `data.scene_order[]`. Scene items reference sources via `source_uuid` in `settings.items[]`.

## Style Guide

- **CSS**: Tailwind utility classes; custom overrides in `<style>` block of index.html
- **JS**: Vanilla ES6+ (const/let, arrow functions); logic grouped in `app` object methods
- **Indentation**: 4 spaces
- **Color palette**: "Energetic Streamer Hub" - Deep Indigo (#0F0529) background, Neon Lime (#32FF00) accents
