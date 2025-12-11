# OBS Scene Collection Transfer

## Project Overview

The **OBS Scene Collection Transfer** tool is a lightweight, web-based utility designed to simplify the management of OBS (Open Broadcaster Software) Scene Collections. It addresses the common pain point of merging or moving specific scenes and sources between different collection files without manual JSON editing.

**Key Capabilities:**
*   **Side-by-Side Management:** Load "Source" (Collection A) and "Destination" (Collection B) JSON files.
*   **Granular Transfer:** Select specific scenes or sources to transfer.
*   **Smart Dependency Resolution:** Automatically detects and transfers all dependent sources when a scene is moved.
*   **Conflict Handling:** Detects UUID and Name collisions, offering options to Skip, Overwrite, Rename, or Smart Relink (map to existing source in destination).
*   **Scene Injection:** Inject sources from Collection A directly into a specific target scene in Collection B.

## Architecture

This is a **Single Page Application (SPA)** built with standard web technologies. It runs entirely client-side, ensuring data privacy and requiring no backend server.

*   **HTML:** `index.html` contains the structure and Tailwind CSS configuration.
*   **JavaScript:** `app.js` encapsulates the logic in a global `app` object, managing state, file parsing, transfer algorithms, and DOM updates.
*   **Styling:** **Tailwind CSS** (via CDN) is used for a responsive, dark-mode interface using the "Energetic Streamer Hub" color palette (Deep Indigo & Neon Lime).

## Usage

### Running the Application
Since this is a static site with no build step:
1.  Simply open `index.html` in any modern web browser.
2.  Alternatively, serve it using a local static file server (e.g., `npx serve .` or `python3 -m http.server`).

### Workflow
1.  **Load Collections:** Drag and drop `.json` OBS collection files into Zone A (Source) and Zone B (Destination).
2.  **Select Items:**
    *   **Scenes:** Choose scenes in Column A to transfer them entirely (including sources).
    *   **Sources:** Choose individual sources in Column A.
3.  **Transfer:** Click the "Transfer" button in the center.
    *   Resolve any conflicts via the modal prompts.
4.  **Save:** Click "Save JSON" in Column B to download the modified collection.

## Development

### Structure
*   `index.html`: Entry point. Contains the UI layout, Tailwind config script, and custom CSS overrides.
*   `app.js`: Core logic.
    *   `state`: Holds the data models for Collection A and B, plus selection sets.
    *   `processData()`: Parses raw OBS JSON into separate Scenes and Sources lists.
    *   `transferToB()`: Main entry point for the transfer logic.
    *   `findDependencies()`: Recursive function to identify all sources used by a scene.
    *   `checkConflict()` & `resolveConflict()`: Logic for handling duplicate items.

### Style Guide
*   **CSS:** Use utility classes from Tailwind wherever possible. Custom overrides are in the `<style>` block of `index.html`.
*   **JS:** Vanilla JavaScript. Prefer modern ES6+ syntax (const/let, arrow functions, async/await). Logic is grouped within the `app` object methods.
*   **Formatting:** Indentation is 4 spaces.

### Dependencies
*   **Tailwind CSS:** Loaded via CDN script.
*   **Google Fonts:** Comfortaa and Material Symbols Outlined.
