# OBS Scene Transfer Tool

A browser-based tool for merging and managing OBS Studio scene collections. Transfer scenes, sources, and their dependencies between collections with intelligent UUID handling and conflict resolution.

![License](https://img.shields.io/badge/license-MIT-green)

## Features

- **Drag & Drop Interface** - Load collections by dragging JSON files or using the file browser
- **Scene Transfer** - Transfer entire scenes with all sources and dependencies from Collection A to B
- **Source Merging** - Merge selected sources from one scene into another
- **Smart UUID Relinking** - Automatically relinks sources with matching names to existing UUIDs in the destination
- **Scene Reordering** - Drag to reorder scenes in Collection B
- **Undo Support** - Undo operations with snapshot history (up to 20 operations)
- **Inline Editing** - Rename scenes and sources, double-click collection name to edit
- **Utility Scene Management** - Hide/show utility scenes (⚙️ prefix) for cleaner workflow

## Getting Started

### Option 1: Use Online
Visit the hosted version (if available) or open `index.html` directly in your browser.

### Option 2: Run Locally
1. Clone this repository:
   ```bash
   git clone https://github.com/2b3pro/OBS-scene-transfer-tool.git
   ```
2. Open `index.html` in your web browser
3. No server or build process required - it's pure vanilla JavaScript!

## How to Use

### Loading Collections
1. **Collection A (Source)** - Drop or browse for the OBS scene collection JSON you want to transfer FROM
2. **Collection B (Destination)** - Drop or browse for the OBS scene collection JSON you want to transfer TO

You can find your OBS scene collections at:
- **Windows**: `%APPDATA%\obs-studio\basic\scenes\`
- **macOS**: `~/Library/Application Support/obs-studio/basic/scenes/`
- **Linux**: `~/.config/obs-studio/basic/scenes/`

### Transferring Scenes

#### Transfer Entire Scene
1. Select a scene in Collection A (click on it)
2. All sources are auto-selected by default
3. Drag the scene to Collection B's scene list:
   - **Drop above/below** a scene to insert at that position
   - **Drop on** a scene to merge selected sources into it

#### Transfer Individual Sources
1. Select a scene in Collection A
2. Check/uncheck individual sources you want to transfer
3. Drag selected sources to a scene in Collection B

### Managing Collection B

- **Reorder Scenes** - Drag scenes up/down to reorder
- **Rename Items** - Click the edit icon next to any scene or source
- **Delete Items** - Click the trash icon (confirms with "Sure?" prompt)
- **Undo** - Click Undo button to revert last operation
- **Edit Collection Name** - Double-click the collection name

### Saving Your Work

- **UNSAVED indicator** - Shows when you have unsaved changes
- **Save Button** - Downloads the modified collection as `originalname_edited.json`
- Import the saved file back into OBS via Scene Collection > Import

### Additional Features

- **Revert (Collection A)** - Restore to original file if you made changes
- **Show/Hide Utility Scenes** - Toggle visibility of ⚙️ prefixed scenes in B
- **Debug Panel** - Click "Debug" button for detailed operation logs

## How It Works

### UUID Handling
OBS uses UUIDs to uniquely identify sources. When transferring:
- If a source with the **same UUID** exists in B, it's skipped (already exists)
- If a source with the **same name** but different UUID exists, references are relinked to B's version
- Otherwise, the source is added as new

### Dependencies
Referenced scenes and grouped sources are automatically transferred with their parent. The tool processes dependencies in the correct order to ensure proper UUID mapping.

## File Structure

```
obs-scene-tool/
├── index.html    # Main HTML with Tailwind CSS
├── app.js        # Application logic
├── LICENSE       # MIT License
└── README.md     # This file
```

## Browser Compatibility

Works in all modern browsers:
- Chrome/Edge (recommended)
- Firefox
- Safari

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT License - see [LICENSE](LICENSE) file for details.

## Support

If you find this tool helpful, consider [buying me a coffee](https://paypal.me/2b3/5)!

---

Made with ❤️ by [2B3 PRODUCTIONS LLC](https://2b3.pro)
