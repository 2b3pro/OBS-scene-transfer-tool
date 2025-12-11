
const app = {
    state: {
        A: { data: null, scenes: [], sources: [], filterScenes: '', filterSources: '', filename: '', originalData: null },
        B: { data: null, scenes: [], sources: [], filterScenes: '', filterSources: '', filename: '', isModified: false },
        selections: {
            A: { scenes: new Set(), sources: new Set() },
            B: { scenes: new Set(), sources: new Set(), targetSceneId: null },
            expandedGroups: new Set() // Store UUIDs of expanded groups
        },
        dragData: null, // Holds info about the item being dragged
        newlyAddedUUIDs: new Set(), // Track newly added items in B for highlighting
        reorderDragData: null, // Holds info for reordering sources within B
        sceneReorderDragData: null, // Holds info for reordering scenes within B
        showUtilityScenes: false, // Toggle to show/hide utility scenes (starting with ⚙️) in B
        undoStack: [], // Stack of snapshots for undo functionality
        pendingDelete: null // Track item pending deletion confirmation { side, type, name }
    },

    init() {
        this.setupDragDrop('A');
        this.setupDragDrop('B');
        this.setupFileInput('A');
        this.setupFileInput('B');
        this.setupSourcesListDropZone();
        this.setupScenesListDropZone();
    },

    // --- Debug Logging ---

    debugLog(message, data = null, type = 'info') {
        const logEl = document.getElementById('debug-log');
        if (!logEl) return;

        const timestamp = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3 });
        const colors = {
            info: 'text-gray-400',
            success: 'text-lime-neon',
            warn: 'text-yellow-400',
            error: 'text-red-400',
            transfer: 'text-cyan-400',
            selection: 'text-purple-400',
            snapshot: 'text-orange-400'
        };

        let html = `<div class="${colors[type] || colors.info}"><span class="text-gray-600">[${timestamp}]</span> ${message}`;

        if (data !== null) {
            if (typeof data === 'object') {
                if (Array.isArray(data)) {
                    html += `<div class="ml-4 text-gray-500">[${data.length} items]: ${data.map(d => typeof d === 'object' ? d.name || d.uuid || JSON.stringify(d) : d).join(', ')}</div>`;
                } else if (data instanceof Set) {
                    html += `<div class="ml-4 text-gray-500">[${data.size} items]: ${Array.from(data).join(', ')}</div>`;
                } else {
                    html += `<div class="ml-4 text-gray-500">${JSON.stringify(data, null, 2).substring(0, 500)}</div>`;
                }
            } else {
                html += ` <span class="text-gray-500">${data}</span>`;
            }
        }

        html += '</div>';
        logEl.innerHTML += html;
        logEl.scrollTop = logEl.scrollHeight;
    },

    debugLogBState(label) {
        if (!this.state.B.data) {
            this.debugLog(`${label}: B has no data`, null, 'snapshot');
            return;
        }

        const sceneCount = this.state.B.data.scene_order?.length || 0;
        const sourceCount = this.state.B.data.sources?.length || 0;
        const sceneNames = this.state.B.data.scene_order?.map(s => s.name) || [];

        this.debugLog(`${label}`, null, 'snapshot');
        this.debugLog(`  B scene_order (${sceneCount})`, sceneNames, 'snapshot');
        this.debugLog(`  B sources total: ${sourceCount}`, null, 'snapshot');
    },

    toggleDebugPanel() {
        const panel = document.getElementById('debug-panel');
        panel.classList.toggle('hidden');
    },

    clearDebugLog() {
        const logEl = document.getElementById('debug-log');
        if (logEl) logEl.innerHTML = '';
    },

    copyDebugLog() {
        const logEl = document.getElementById('debug-log');
        if (logEl) {
            const text = logEl.innerText;
            navigator.clipboard.writeText(text).then(() => {
                this.debugLog('Log copied to clipboard', null, 'success');
            }).catch(err => {
                console.error('Failed to copy:', err);
            });
        }
    },

    setupDragDrop(side) {
        const zone = document.getElementById(`drop-zone-${side}`);

        zone.addEventListener('dragover', (e) => {
            e.preventDefault();
            zone.classList.add('drag-over');
        });

        zone.addEventListener('dragleave', (e) => {
            e.preventDefault();
            zone.classList.remove('drag-over');
        });

        zone.addEventListener('drop', (e) => {
            e.preventDefault();
            zone.classList.remove('drag-over');
            const file = e.dataTransfer.files[0];
            if (file && file.name.endsWith('.json')) {
                this.handleFile(file, side);
            } else {
                alert('Please upload a valid .json file');
            }
        });
    },

    setupFileInput(side) {
        document.getElementById(`file-input-${side}`).addEventListener('change', (e) => {
            if (e.target.files[0]) {
                this.handleFile(e.target.files[0], side);
            }
        });
    },

    async handleFile(file, side) {
        try {
            const text = await file.text();
            const json = JSON.parse(text);

            // Basic validation
            if (!json.sources && !json.scene_order) {
                throw new Error("Invalid OBS Collection format");
            }

            this.state[side].data = json;
            this.state[side].name = json.name;
            // Store original filename (without .json extension)
            this.state[side].filename = file.name.replace(/\.json$/i, '');
            if (side === 'A') {
                // Store original data for revert functionality
                this.state.A.originalData = JSON.parse(JSON.stringify(json));
            }
            if (side === 'B') {
                this.state.B.isModified = false;
            }
            this.processData(side);

            this.updateUI(side);
        } catch (err) {
            console.error(err);
            alert("Error parsing file: " + err.message);
        }
    },

    processData(side) {
        const data = this.state[side].data;
        let allSources = data.sources || [];
        if (data.groups) {
            allSources = [...allSources, ...data.groups];
        }

        // Separate Scenes from Sources
        // In OBS, scenes are also sources but with id='scene'
        const allScenes = allSources.filter(s => s.id === 'scene');
        this.state[side].sources = allSources.filter(s => s.id !== 'scene');

        // Separate utility scenes (⚙️) from regular scenes
        const utilityScenes = allScenes.filter(s => s.name.startsWith('⚙️'));
        const regularScenes = allScenes.filter(s => !s.name.startsWith('⚙️'));

        // Sort regular scenes by scene_order (excluding utility scenes)
        if (data.scene_order) {
            const regularOrder = data.scene_order.filter(s => !s.name.startsWith('⚙️'));
            const orderMap = new Map(regularOrder.map((item, index) => [item.name, index]));
            regularScenes.sort((a, b) => {
                const indexA = orderMap.has(a.name) ? orderMap.get(a.name) : Infinity;
                const indexB = orderMap.has(b.name) ? orderMap.get(b.name) : Infinity;
                return indexA - indexB;
            });
        }

        // Sort utility scenes alphabetically
        utilityScenes.sort((a, b) => a.name.localeCompare(b.name));

        // Combine: regular scenes first, then utility scenes
        this.state[side].scenes = [...regularScenes, ...utilityScenes];

        // Sources: Keep original JSON order
    },

    updateUI(side) {
        // Toggle Drop Zone vs Content
        const hasData = !!this.state[side].data;
        document.getElementById(`drop-zone-${side}`).classList.toggle('hidden', hasData);
        document.getElementById(`content-${side}`).classList.toggle('hidden', !hasData);
        document.getElementById(`reset-${side}`).classList.toggle('hidden', !hasData);

        if (side === 'B') {
            document.getElementById(`save-B`).classList.toggle('hidden', !hasData);
        }

        if (!hasData) return;

        // Update Headers
        document.getElementById(`name-${side}`).textContent = this.state[side].data.name || "Untitled";
        document.getElementById(`stats-${side}`).textContent = `${this.state[side].scenes.length} Scenes, ${this.state[side].sources.length} Sources`;

        // Render Lists
        this.renderList(side, 'scenes');
        this.renderSourceList(side);
    },

    renderList(side, type) {
        const listEl = document.getElementById(`list-${type}-${side}`);
        listEl.innerHTML = '';

        const filterVal = (side === 'A' ? this.state.A : this.state.B)[type === 'scenes' ? 'filterScenes' : 'filterSources'].toLowerCase();
        let items = this.state[side][type];

        // Hide utility scenes (starting with ⚙️) in B's scene list unless toggle is on
        if (side === 'B' && type === 'scenes' && !this.state.showUtilityScenes) {
            items = items.filter(item => !item.name.startsWith('⚙️'));
        }

        // Filter Sources by Selected Scenes
        if (type === 'sources') {
            const selectedSceneNames = this.state.selections[side].scenes;
            if (selectedSceneNames.size > 0) {
                const selectedSceneUUIDs = this.state[side].scenes
                    .filter(s => selectedSceneNames.has(s.name))
                    .map(s => s.uuid);

                const allowedUUIDs = this.getDeepDependencies(selectedSceneUUIDs, side);
                items = items.filter(s => allowedUUIDs.has(s.uuid));
            }
        }

        if (filterVal) {
            items = items.filter(i => i.name.toLowerCase().includes(filterVal));
        }

        items.forEach((item, displayIndex) => {
            const li = document.createElement('li');
            const isDropTarget = side === 'B' && type === 'scenes';
            const isDraggableScene = side === 'A' && type === 'scenes';
            const isBSceneReorderable = side === 'B' && type === 'scenes';
            const isNewlyAdded = side === 'B' && type === 'scenes' && this.state.newlyAddedUUIDs.has(item.uuid);

            // For B scenes, use the display index directly since scenes array is already sorted
            // and matches what user sees (utility scenes ⚙️ are hidden via renderList filter)
            let sceneOrderIndex = displayIndex;

            let classes = "flex items-center gap-3 border-b border-white/5 px-3 py-2 cursor-pointer hover:bg-white/5 transition-colors group";
            if (isDraggableScene || isBSceneReorderable) classes += ' draggable-item';
            if (isNewlyAdded) classes += ' newly-added';
            li.className = classes;

            if (isDropTarget) {
                li.dataset.sceneName = item.name;
                li.dataset.sceneUuid = item.uuid;
                li.dataset.sceneIndex = sceneOrderIndex;
            }

            if (isDraggableScene) {
                li.draggable = true;
                li.dataset.uuid = item.uuid;
                li.dataset.type = 'scene';
            }

            if (isBSceneReorderable) {
                li.draggable = true;
                li.dataset.uuid = item.uuid;
                li.dataset.sceneIndex = sceneOrderIndex;
            }

            const isSelected = type === 'scenes' ? this.state.selections[side].scenes.has(item.name) :
                type === 'sources' ? this.state.selections[side].sources.has(item.name) : false;

            // For B Scenes, we only allow single selection (Target Node)
            const isTarget = side === 'B' && type === 'scenes' && this.state.selections.B.targetSceneId === item.name;

            let checkboxHtml = '';
            const dragHandleHtml = (isDraggableScene || isBSceneReorderable) ? `<span class="material-symbols-outlined text-[14px] text-gray-text opacity-50 group-hover:opacity-100">drag_indicator</span>` : '';

            if (side === 'A' && type === 'scenes') {
                checkboxHtml = `<input type="radio" name="scene-selection-${side}" ${isSelected ? 'checked' : ''} class="h-4 w-4 bg-transparent border-gray-500 text-lime-neon focus:ring-lime-neon">`;
            } else if (side === 'A') {
                checkboxHtml = `<input type="checkbox" ${isSelected ? 'checked' : ''} class="checkbox-custom h-4 w-4 bg-transparent border-gray-500 rounded focus:ring-lime-neon text-lime-neon">`;
            } else if (side === 'B' && type === 'scenes') {
                checkboxHtml = `<input type="radio" name="target-scene" ${isTarget ? 'checked' : ''} class="h-4 w-4 bg-transparent border-gray-500 text-lime-neon focus:ring-lime-neon">`;
            }

            // Check if this item is pending deletion
            const isPendingDelete = this.state.pendingDelete?.side === side &&
                                    this.state.pendingDelete?.type === type &&
                                    this.state.pendingDelete?.name === item.name;

            const deleteButtonHtml = isPendingDelete
                ? `<button class="text-red-500 hover:text-red-400 text-xs font-bold animate-pulse" onclick="app.deleteItem('${side}', '${type}', '${item.name}', event)" title="Click to confirm">Sure?</button>`
                : `<button class="text-red-400 hover:text-red-300" onclick="app.deleteItem('${side}', '${type}', '${item.name}', event)" title="Delete">
                        <span class="material-symbols-outlined text-[16px]">delete</span>
                    </button>`;

            li.innerHTML = `
                ${dragHandleHtml}
                ${checkboxHtml}
                <span class="text-xs truncate flex-1 text-gray-300 select-none">${item.name}</span>
                <div class="flex gap-1 ${isPendingDelete ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} transition-opacity">
                    <button class="text-gray-400 hover:text-white" onclick="app.renameItem('${side}', '${type}', '${item.name}', event)" title="Rename">
                        <span class="material-symbols-outlined text-[16px]">edit</span>
                    </button>
                    ${deleteButtonHtml}
                </div>
            `;

            // Drag handlers for A scenes (transfer to B)
            if (isDraggableScene) {
                li.addEventListener('dragstart', (e) => this.handleSceneDragStart(e, item));
                li.addEventListener('dragend', (e) => this.handleDragEnd(e));
            }

            // Drag/Drop handlers for B scenes (reorder AND accept transfers)
            if (isBSceneReorderable) {
                li.addEventListener('dragstart', (e) => this.handleSceneReorderDragStart(e, item, sceneOrderIndex));
                li.addEventListener('dragend', (e) => this.handleSceneReorderDragEnd(e));
                li.addEventListener('dragover', (e) => this.handleSceneDragOver(e, li, sceneOrderIndex));
                li.addEventListener('dragleave', (e) => this.handleSceneDragLeave(e, li));
                li.addEventListener('drop', (e) => this.handleSceneDrop(e, item, sceneOrderIndex));
            }

            // Click Handler
            li.addEventListener('click', (e) => {
                if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;

                if (side === 'A') {
                    this.toggleSelection(side, type, item.name);
                } else if (side === 'B' && type === 'scenes') {
                    this.setTargetScene(item.name);
                }
            });

            listEl.appendChild(li);
        });
    },

    renameItem(side, type, oldName, e) {
        e.stopPropagation();
        const newName = prompt("Enter new name for " + oldName + ":", oldName);
        if (!newName || newName === oldName) return;

        // Validation: Check if exists
        const exists = this.state[side].scenes.find(s => s.name === newName) ||
            this.state[side].sources.find(s => s.name === newName);
        if (exists) {
            alert("Name already exists in this collection.");
            return;
        }

        // Logic
        const data = this.state[side].data;
        const item = data.sources.find(s => s.name === oldName);

        if (item) {
            item.name = newName;

            // Update Scene Order if needed
            if (type === 'scenes' && data.scene_order) {
                const so = data.scene_order.find(s => s.name === oldName);
                if (so) so.name = newName;
            }

            // Update References in all scenes in this collection
            // Because if we renamed a source, any scene using it needs to update the item name
            this.updateReferencesInCollection(side, item.uuid, newName);

            // Show revert button for A when modified
            if (side === 'A') this.showRevertButton('A');

            this.processData(side);
            this.updateUI(side);
        }
    },

    updateReferencesInCollection(side, uuid, newName) {
        const scenes = this.state[side].data.sources.filter(s => s.id === 'scene');
        scenes.forEach(scene => {
            if (scene.settings && scene.settings.items) {
                scene.settings.items.forEach(sceneItem => {
                    if (sceneItem.source_uuid === uuid) {
                        sceneItem.name = newName;
                    }
                });
            }
        });
    },

    renderSourceList(side) {
        const listEl = document.getElementById(`list-sources-${side}`);
        listEl.innerHTML = '';

        const filterVal = this.state[side].filterSources.toLowerCase();
        let itemsToRender = [];
        let sceneItemIndices = []; // Track original indices for reordering

        // Check if a scene is selected
        // For side A, use selections.A.scenes; for side B, use targetSceneId
        let selectedSceneName = null;
        if (side === 'A') {
            const selectedSceneNames = this.state.selections.A.scenes;
            if (selectedSceneNames.size > 0) {
                selectedSceneName = selectedSceneNames.values().next().value;
            }
        } else {
            selectedSceneName = this.state.selections.B.targetSceneId;
        }

        if (selectedSceneName) {
            // Single selection mode logic
            const scene = this.state[side].scenes.find(s => s.name === selectedSceneName);

            if (scene && scene.settings && scene.settings.items) {
                // Use the scene's own items list to guarantee order and hierarchy
                // OBS usually stores items in the array.
                scene.settings.items.forEach((sceneItem, index) => {
                    if (sceneItem.group_item_backup) return; // Skip items that are inside a group (avoid duplication)

                    const source = this.state[side].sources.find(s => s.uuid === sceneItem.source_uuid) ||
                                   this.state[side].scenes.find(s => s.uuid === sceneItem.source_uuid);
                    if (source) {
                        itemsToRender.push(source);
                        sceneItemIndices.push(index);
                    }
                });

                // OBS usually stores items from bottom to top, so reverse to display top-to-bottom
                itemsToRender.reverse();
                sceneItemIndices.reverse();
            }
        } else {
            // No scene selected: Show all sources (flat inventory)
            itemsToRender = this.state[side].sources;
        }

        itemsToRender.forEach((item, displayIndex) => {
            // Pass scene item index for B when scene is selected (enables reordering)
            const sceneItemIndex = (side === 'B' && selectedSceneName) ? sceneItemIndices[displayIndex] : null;
            const element = this.renderSourceItem(item, side, 0, filterVal, sceneItemIndex);
            if (element) listEl.appendChild(element);
        });
    },

    renderSourceItem(item, side, depth, filterVal, sceneItemIndex = null, parentIsNewlyAdded = false) {
        // Don't highlight children if their parent group is already highlighted
        const isNewlyAdded = !parentIsNewlyAdded && side === 'B' && this.state.newlyAddedUUIDs.has(item.uuid);
        const isReorderable = side === 'B' && sceneItemIndex !== null;

        // Special handling for Referenced Scenes (whether top-level or nested)
        if (item.id === 'scene') {
             // Check if item itself matches filter (referenced scenes don't expand so we don't check children)
            if (filterVal && !item.name.toLowerCase().includes(filterVal)) return null;

            const li = document.createElement('li');
            const isDraggable = side === 'A';
            let classes = `flex flex-col border-b border-white/5 pr-3 cursor-pointer hover:bg-white/5 transition-colors group` + (depth > 0 ? ' pl-6' : ' pl-3');
            if (isDraggable) classes += ' draggable-item';
            if (isNewlyAdded) classes += ' newly-added';
            if (isReorderable) classes += ' draggable-item';
            li.className = classes;

            if (isDraggable) {
                li.draggable = true;
                li.dataset.uuid = item.uuid;
                li.dataset.type = 'scene';
            }
            if (isReorderable) {
                li.draggable = true;
                li.dataset.uuid = item.uuid;
                li.dataset.index = sceneItemIndex;
            }

            // Check if this referenced scene is selected (for A side)
            const isSelected = side === 'A' && this.state.selections.A.sources.has(item.name);

            // Referenced Scene UI - consistent spacing for both A and B
            const dragHandleHtml = (isDraggable || isReorderable) ? `<span class="material-symbols-outlined text-[14px] text-gray-text opacity-50 group-hover:opacity-100">drag_indicator</span>` : '';

            // Add checkbox for A side to allow selection of referenced scenes
            let checkboxHtml = '';
            if (side === 'A') {
                checkboxHtml = `<input type="checkbox" ${isSelected ? 'checked' : ''} class="checkbox-custom h-4 w-4 bg-transparent border-gray-500 rounded focus:ring-lime-neon text-lime-neon">`;
            } else {
                checkboxHtml = `<span class="w-4"></span>`;
            }

            const actionsHtml = side === 'B' ? `
                <div class="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button class="text-gray-400 hover:text-white" onclick="app.renameItem('${side}', 'sources', '${item.name}', event)" title="Rename">
                        <span class="material-symbols-outlined text-[16px]">edit</span>
                    </button>
                    <button class="text-red-400 hover:text-red-300" onclick="app.removeFromScene('${item.uuid}', event)" title="Remove from scene">
                        <span class="material-symbols-outlined text-[16px]">delete</span>
                    </button>
                </div>
            ` : '';

            li.innerHTML = `
                <div class="flex items-center gap-3 py-2">
                    ${dragHandleHtml}
                    <span class="w-4"></span>
                    ${checkboxHtml}
                    <span class="material-symbols-outlined text-[16px] text-gray-text mr-[-8px]">video_camera_front</span>
                    <span class="text-xs truncate flex-1 text-gray-300 select-none italic">${item.name}</span>
                    ${actionsHtml}
                </div>
            `;

            // Drag handlers for A (transfer)
            if (isDraggable) {
                li.addEventListener('dragstart', (e) => this.handleDragStart(e, item, 'scene'));
                li.addEventListener('dragend', (e) => this.handleDragEnd(e));
            }

            // Drag handlers for B (reorder AND accept transfers from A)
            if (isReorderable) {
                li.addEventListener('dragstart', (e) => this.handleReorderDragStart(e, item, sceneItemIndex));
                li.addEventListener('dragend', (e) => this.handleReorderDragEnd(e));
                li.addEventListener('dragover', (e) => this.handleSourceDragOver(e, li, sceneItemIndex));
                li.addEventListener('dragleave', (e) => this.handleSourceDragLeave(e, li));
                li.addEventListener('drop', (e) => this.handleSourceDrop(e, sceneItemIndex));
            }

            // Click handler for A to toggle selection
            if (side === 'A') {
                li.firstElementChild.addEventListener('click', (e) => {
                    if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
                    this.toggleSelection('A', 'sources', item.name);
                });
            }

            return li;
        }

        const isGroup = item.id === 'group';
        const isExpanded = this.state.selections.expandedGroups.has(item.uuid);

        // Check if item itself matches filter or if any of its children match
        const matchesFilter = !filterVal || item.name.toLowerCase().includes(filterVal);
        
        let childrenMatchingFilter = false;
        if (isGroup && item.settings && item.settings.items) {
            // Recursively check if any child matches the filter
            const allDescendantUUIDs = this.getDeepDependencies([item.uuid], side);
            for (const uuid of allDescendantUUIDs) {
                const childSource = this.state[side].sources.find(s => s.uuid === uuid) || this.state[side].scenes.find(s => s.uuid === uuid);
                if (childSource && childSource.name.toLowerCase().includes(filterVal)) {
                    childrenMatchingFilter = true;
                    break;
                }
            }
        }

        // If item doesn't match filter and none of its children match, don't render
        if (!matchesFilter && !childrenMatchingFilter && filterVal) {
            return null;
        }

        const li = document.createElement('li');
        const isDraggable = side === 'A';
        let classes = `flex flex-col border-b border-white/5 pr-3 cursor-pointer hover:bg-white/5 transition-colors group` + (depth > 0 ? ' pl-6' : ' pl-3');
        if (isDraggable) classes += ' draggable-item';
        if (isNewlyAdded) classes += ' newly-added';
        if (isReorderable) classes += ' draggable-item';
        li.className = classes;

        if (isDraggable) {
            li.draggable = true;
            li.dataset.uuid = item.uuid;
            li.dataset.type = isGroup ? 'group' : 'source';
        }
        if (isReorderable) {
            li.draggable = true;
            li.dataset.uuid = item.uuid;
            li.dataset.index = sceneItemIndex;
        }

        const isSelected = this.state.selections[side].sources.has(item.name);

        let checkboxHtml = '';
        if (side === 'A') {
            checkboxHtml = `<input type="checkbox" ${isSelected ? 'checked' : ''} class="checkbox-custom h-4 w-4 bg-transparent border-gray-500 rounded focus:ring-lime-neon text-lime-neon">`;
        } else {
            // Spacer to align with A's checkbox
            checkboxHtml = `<span class="w-4"></span>`;
        }

        const dragHandleHtml = (isDraggable || isReorderable) ? `<span class="material-symbols-outlined text-[14px] text-gray-text opacity-50 group-hover:opacity-100">drag_indicator</span>` : '';

        // Different delete action for B (remove from scene) vs A (delete source)
        const isRemoveFromScene = side === 'B' && sceneItemIndex !== null;
        const deleteAction = isRemoveFromScene
            ? `app.removeFromScene('${item.uuid}', event)`
            : `app.deleteItem('${side}', 'sources', '${item.name}', event)`;
        const deleteTitle = isRemoveFromScene ? 'Remove from scene' : 'Delete';

        // Check if this item is pending deletion (only for deleteItem, not removeFromScene)
        const isPendingDelete = !isRemoveFromScene &&
                                this.state.pendingDelete?.side === side &&
                                this.state.pendingDelete?.type === 'sources' &&
                                this.state.pendingDelete?.name === item.name;

        const deleteButtonHtml = isPendingDelete
            ? `<button class="text-red-500 hover:text-red-400 text-xs font-bold animate-pulse" onclick="${deleteAction}" title="Click to confirm">Sure?</button>`
            : `<button class="text-red-400 hover:text-red-300" onclick="${deleteAction}" title="${deleteTitle}">
                    <span class="material-symbols-outlined text-[16px]">delete</span>
                </button>`;

        li.innerHTML = `
            <div class="flex items-center gap-3 py-2">
                ${dragHandleHtml}
                ${isGroup ? `<span class="material-symbols-outlined text-[16px] text-gray-text transition-transform ${isExpanded ? 'rotate-90' : ''}">chevron_right</span>` : `<span class="w-4"></span>`}
                ${checkboxHtml}
                ${isGroup ? `<span class="material-symbols-outlined text-[16px] text-lime-neon mr-[-8px]">folder</span>` : ''}
                <span class="text-xs truncate flex-1 text-gray-300 select-none">${item.name}</span>
                <div class="flex gap-1 ${isPendingDelete ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} transition-opacity">
                    <button class="text-gray-400 hover:text-white" onclick="app.renameItem('${side}', 'sources', '${item.name}', event)" title="Rename">
                        <span class="material-symbols-outlined text-[16px]">edit</span>
                    </button>
                    ${deleteButtonHtml}
                </div>
            </div>
        `;

        // Drag handlers for A (transfer)
        if (isDraggable) {
            li.addEventListener('dragstart', (e) => this.handleDragStart(e, item, isGroup ? 'group' : 'source'));
            li.addEventListener('dragend', (e) => this.handleDragEnd(e));
        }

        // Drag handlers for B (reorder AND accept transfers from A)
        if (isReorderable) {
            li.addEventListener('dragstart', (e) => this.handleReorderDragStart(e, item, sceneItemIndex));
            li.addEventListener('dragend', (e) => this.handleReorderDragEnd(e));
            li.addEventListener('dragover', (e) => this.handleSourceDragOver(e, li, sceneItemIndex));
            li.addEventListener('dragleave', (e) => this.handleSourceDragLeave(e, li));
            li.addEventListener('drop', (e) => this.handleSourceDrop(e, sceneItemIndex));
        }

        // Click Handler for selection/expansion
        li.firstElementChild.addEventListener('click', (e) => {
            if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;

            // Check if clicked on chevron (expand/collapse)
            const clickedChevron = e.target.closest('.material-symbols-outlined')?.textContent === 'chevron_right';

            if (isGroup && clickedChevron) {
                // Clicking chevron expands/collapses
                this.toggleGroupExpansion(item.uuid, side);
            } else if (isGroup && side === 'A') {
                // Clicking elsewhere on group row selects/deselects group + contents
                this.toggleGroupSelection(side, item);
            } else if (side === 'A') {
                // Regular source selection
                this.toggleSelection(side, 'sources', item.name);
            }
        });

        if (isGroup && isExpanded) {
            const ul = document.createElement('ul');
            ul.className = 'flex flex-col';

            const groupItems = item.settings.items || [];

            groupItems.forEach(groupItem => {
                // Find in all sources (could be scene or source)
                const childSource = this.state[side].sources.find(s => s.uuid === groupItem.source_uuid) || this.state[side].scenes.find(s => s.uuid === groupItem.source_uuid);
                
                if (childSource) {
                    const childElement = this.renderSourceItem(childSource, side, depth + 1, filterVal, null, isNewlyAdded);
                    if (childElement) ul.appendChild(childElement);
                }
            });
            li.appendChild(ul);
        }

        return li;
    },

    toggleGroupExpansion(uuid, side) {
        if (this.state.selections.expandedGroups.has(uuid)) {
            this.state.selections.expandedGroups.delete(uuid);
        } else {
            this.state.selections.expandedGroups.add(uuid);
        }
        this.renderSourceList(side);
    },
    
    toggleSelection(side, type, id) {
        const set = this.state.selections[side][type];

        if (type === 'scenes') {
            // Single selection for scenes
            if (set.has(id)) {
                set.delete(id); // Allow deselecting the current one
                // Clear source selections when scene is deselected
                this.state.selections[side].sources.clear();
                this.debugLog(`Scene deselected: "${id}"`, null, 'selection');
            } else {
                set.clear(); // Clear others
                set.add(id);
                // Auto-select all sources in the newly selected scene
                this.selectAllSourcesInScene(side, id);
                this.debugLog(`Scene selected: "${id}"`, null, 'selection');
                this.debugLog(`Auto-selected sources:`, this.state.selections[side].sources, 'selection');
            }
        } else {
            // Multi-selection for sources
            if (set.has(id)) {
                set.delete(id);
                this.debugLog(`Source deselected: "${id}"`, null, 'selection');
            } else {
                set.add(id);
                this.debugLog(`Source selected: "${id}"`, null, 'selection');
            }
        }

        if (type === 'scenes') {
            this.renderList(side, 'scenes');
            this.renderSourceList(side); // Re-render sources to apply filtering
        } else {
            this.renderSourceList(side);
        }
    },

    // Select all sources within a specific scene (including group contents)
    selectAllSourcesInScene(side, sceneName) {
        const scene = this.state[side].scenes.find(s => s.name === sceneName);
        if (!scene || !scene.settings || !scene.settings.items) return;

        this.state.selections[side].sources.clear();

        scene.settings.items.forEach(sceneItem => {
            if (sceneItem.group_item_backup) return; // Skip items inside groups

            const source = this.state[side].sources.find(s => s.uuid === sceneItem.source_uuid) ||
                           this.state[side].scenes.find(s => s.uuid === sceneItem.source_uuid);
            if (source) {
                this.state.selections[side].sources.add(source.name);

                // If it's a group, also select all its contents recursively
                if (source.id === 'group') {
                    const groupContents = this.getGroupContents(source, side);
                    groupContents.forEach(item => this.state.selections[side].sources.add(item.name));
                }
            }
        });
    },

    // Toggle selection of a group and all its contents
    toggleGroupSelection(side, group) {
        const set = this.state.selections[side].sources;
        const isSelected = set.has(group.name);

        // Get all items in the group (recursively)
        const groupItems = this.getGroupContents(group, side);

        if (isSelected) {
            // Deselect group and all contents
            set.delete(group.name);
            groupItems.forEach(item => set.delete(item.name));
        } else {
            // Select group and all contents
            set.add(group.name);
            groupItems.forEach(item => set.add(item.name));
        }

        this.renderSourceList(side);
    },

    // Get all contents of a group recursively
    getGroupContents(group, side) {
        const contents = [];
        if (!group.settings || !group.settings.items) return contents;

        group.settings.items.forEach(groupItem => {
            const source = this.state[side].sources.find(s => s.uuid === groupItem.source_uuid) ||
                           this.state[side].scenes.find(s => s.uuid === groupItem.source_uuid);
            if (source) {
                contents.push(source);
                // Recursively get contents if it's also a group
                if (source.id === 'group') {
                    contents.push(...this.getGroupContents(source, side));
                }
            }
        });

        return contents;
    },

    createBlankScene() {
        if (!this.state.B.data) {
            alert('Please load Collection B first.');
            return;
        }

        const name = prompt('Enter scene name (e.g., "---- Cameras" for a separator):', '---- ');
        if (!name || !name.trim()) return;

        // Check if name already exists
        const exists = this.state.B.data.sources.find(s => s.name === name && s.id === 'scene');
        if (exists) {
            alert('A scene with this name already exists.');
            return;
        }

        this.saveSnapshot(`Create scene "${name.trim()}"`);

        // Generate a UUID
        const uuid = crypto.randomUUID();

        // Create the blank scene
        const newScene = {
            name: name.trim(),
            uuid: uuid,
            id: 'scene',
            versioned_id: 'scene',
            settings: {
                custom_size: false,
                id_counter: 1,
                items: []
            }
        };

        // Add to sources
        this.state.B.data.sources.push(newScene);

        // Add to scene_order
        if (!this.state.B.data.scene_order) this.state.B.data.scene_order = [];
        this.state.B.data.scene_order.push({ name: name.trim() });

        // Track as newly added
        this.state.newlyAddedUUIDs.add(uuid);

        // Refresh UI
        this.processData('B');
        this.updateUI('B');
    },

    setTargetScene(id) {
        if (this.state.selections.B.targetSceneId === id) {
            this.state.selections.B.targetSceneId = null; // Toggle off
        } else {
            this.state.selections.B.targetSceneId = id;
        }
        this.renderList('B', 'scenes');
        this.renderSourceList('B'); // Re-render sources filtered by selected scene
    },

    selectAllScenes(side) {
        this.state[side].scenes.forEach(s => this.state.selections[side].scenes.add(s.name));
        this.renderList(side, 'scenes');
        this.renderList(side, 'sources');
    },
    deselectAllScenes(side) {
        this.state.selections[side].scenes.clear();
        this.renderList(side, 'scenes');
        this.renderList(side, 'sources');
    },
    selectAllSources(side) {
        // Get the currently selected scene
        const selectedSceneName = Array.from(this.state.selections[side].scenes)[0];
        if (selectedSceneName) {
            // Select all sources in the selected scene
            this.selectAllSourcesInScene(side, selectedSceneName);
        } else {
            // No scene selected - select all sources
            this.state[side].sources.forEach(s => this.state.selections[side].sources.add(s.name));
        }
        this.renderSourceList(side);
    },
    deselectAllSources(side) {
        this.state.selections[side].sources.clear();
        this.renderList(side, 'sources');
    },

    filterScenes(side, val) {
        this.state[side].filterScenes = val;
        this.renderList(side, 'scenes');
    },
    filterSources(side, val) {
        this.state[side].filterSources = val;
        this.renderList(side, 'sources');
    },

    toggleUtilityScenes() {
        this.state.showUtilityScenes = !this.state.showUtilityScenes;
        this.renderList('B', 'scenes');
    },

    // --- Undo Functionality ---

    saveSnapshot(description) {
        if (!this.state.B.data) return;

        // Mark B as modified on first change
        if (!this.state.B.isModified) {
            this.state.B.isModified = true;
            this.updateSaveButton();
        }

        // Save a deep copy of B's data and newlyAddedUUIDs
        const snapshot = {
            description: description,
            data: JSON.parse(JSON.stringify(this.state.B.data)),
            newlyAddedUUIDs: new Set(this.state.newlyAddedUUIDs),
            timestamp: Date.now()
        };

        this.state.undoStack.push(snapshot);

        // Limit stack size to prevent memory issues (keep last 20 operations)
        if (this.state.undoStack.length > 20) {
            this.state.undoStack.shift();
        }

        this.updateUndoButton();
    },

    undo() {
        if (this.state.undoStack.length === 0) {
            alert('Nothing to undo.');
            return;
        }

        const snapshot = this.state.undoStack.pop();

        // Restore B's data
        this.state.B.data = snapshot.data;
        this.state.newlyAddedUUIDs = snapshot.newlyAddedUUIDs;

        // Refresh UI
        this.processData('B');
        this.updateUI('B');
        this.updateUndoButton();
    },

    updateUndoButton() {
        const undoBtn = document.getElementById('undo-B');
        if (undoBtn) {
            const hasUndo = this.state.undoStack.length > 0;
            undoBtn.classList.toggle('hidden', !hasUndo);
            if (hasUndo) {
                const lastAction = this.state.undoStack[this.state.undoStack.length - 1];
                undoBtn.title = `Undo: ${lastAction.description}`;
            }
        }
    },

    updateSaveButton() {
        const saveBtn = document.getElementById('save-B');
        const unsavedIndicator = document.getElementById('unsaved-indicator-B');

        if (this.state.B.isModified) {
            const baseName = this.state.B.filename || this.state.B.name;
            if (saveBtn) saveBtn.innerHTML = `Save: ${baseName}_edited.json`;
            if (unsavedIndicator) unsavedIndicator.classList.remove('hidden');
        } else {
            if (saveBtn) saveBtn.innerHTML = 'Save';
            if (unsavedIndicator) unsavedIndicator.classList.add('hidden');
        }
    },

    saveCollection() {
        if (!this.state.B.data) return;

        const baseName = this.state.B.filename || this.state.B.name;
        const filename = baseName + '_edited.json';

        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(this.state.B.data, null, 4));
        const downloadAnchorNode = document.createElement('a');
        downloadAnchorNode.setAttribute("href", dataStr);
        downloadAnchorNode.setAttribute("download", filename);
        document.body.appendChild(downloadAnchorNode);
        downloadAnchorNode.click();
        downloadAnchorNode.remove();

        // Mark as saved
        this.state.B.isModified = false;
        this.updateSaveButton();
    },

    revertCollection(side) {
        if (side === 'A' && this.state.A.originalData) {
            this.state.A.data = JSON.parse(JSON.stringify(this.state.A.originalData));
            this.processData('A');
            this.updateUI('A');
            // Clear selections
            this.state.selections.A.scenes.clear();
            this.state.selections.A.sources.clear();
            // Hide revert button after revert
            const revertBtn = document.getElementById('revert-A');
            if (revertBtn) revertBtn.classList.add('hidden');
        }
    },

    showRevertButton(side) {
        if (side === 'A') {
            const revertBtn = document.getElementById('revert-A');
            if (revertBtn) revertBtn.classList.remove('hidden');
        }
    },

    editCollectionName(side) {
        const nameEl = document.getElementById(`name-${side}`);
        if (!nameEl || !this.state[side].data) return;

        const currentName = this.state[side].data.name;

        // Create inline input
        const input = document.createElement('input');
        input.type = 'text';
        input.value = currentName;
        input.className = 'bg-transparent border border-lime-neon rounded px-2 py-0.5 text-white font-bold focus:outline-none focus:ring-1 focus:ring-lime-neon w-full';

        const saveEdit = () => {
            const newName = input.value.trim();
            if (newName && newName !== currentName) {
                this.state[side].data.name = newName;
                this.state[side].name = newName;
                // Mark as modified
                if (side === 'B' && !this.state.B.isModified) {
                    this.state.B.isModified = true;
                    this.updateSaveButton();
                }
            }
            nameEl.textContent = this.state[side].data.name;
        };

        input.addEventListener('blur', saveEdit);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                input.blur();
            } else if (e.key === 'Escape') {
                input.value = currentName;
                input.blur();
            }
        });

        nameEl.textContent = '';
        nameEl.appendChild(input);
        input.focus();
        input.select();
    },

    resetCollection(side) {
        this.state[side].data = null;
        this.state[side].scenes = [];
        this.state[side].sources = [];
        this.state.selections[side].scenes = new Set();
        this.state.selections[side].sources = new Set();
        if (side === 'A') {
            this.state.A.originalData = null;
            this.state.A.filename = '';
            const revertBtn = document.getElementById('revert-A');
            if (revertBtn) revertBtn.classList.add('hidden');
        }
        if (side === 'B') {
            this.state.selections.B.targetSceneId = null;
            this.state.undoStack = []; // Clear undo stack when B is reset
            this.state.newlyAddedUUIDs.clear();
            this.state.B.isModified = false;
            this.state.B.filename = '';
            this.updateUndoButton();
            // Reset save button and hide indicator
            const saveBtn = document.getElementById('save-B');
            const unsavedIndicator = document.getElementById('unsaved-indicator-B');
            if (saveBtn) saveBtn.innerHTML = 'Save';
            if (unsavedIndicator) unsavedIndicator.classList.add('hidden');
        }
        this.updateUI(side);
    },

    deleteItem(side, type, name, e) {
        e.stopPropagation();

        const pending = this.state.pendingDelete;

        // Check if this is a confirmation click
        if (pending && pending.side === side && pending.type === type && pending.name === name) {
            // Confirmed - do the delete
            this.state.pendingDelete = null;

            // Remove from memory
            const data = this.state[side].data;
            const index = data.sources.findIndex(s => s.name === name);
            if (index > -1) {
                data.sources.splice(index, 1);
            }

            // Also remove from scene_order if it's a scene
            if (type === 'scenes') {
                const orderIndex = data.scene_order.findIndex(s => s.name === name);
                if (orderIndex > -1) data.scene_order.splice(orderIndex, 1);
            }

            // Show revert button for A when modified
            if (side === 'A') this.showRevertButton('A');

            this.processData(side);
            this.updateUI(side);
        } else {
            // First click - show confirmation
            this.state.pendingDelete = { side, type, name };
            // Re-render to show "Sure?" button
            if (type === 'scenes') {
                this.renderList(side, 'scenes');
            } else {
                this.renderSourceList(side);
            }

            // Auto-cancel after 3 seconds
            setTimeout(() => {
                if (this.state.pendingDelete?.name === name) {
                    this.state.pendingDelete = null;
                    if (type === 'scenes') {
                        this.renderList(side, 'scenes');
                    } else {
                        this.renderSourceList(side);
                    }
                }
            }, 3000);
        }
    },

    cancelPendingDelete() {
        this.state.pendingDelete = null;
    },


    // --- Transfer Logic ---

    getDeepDependencies(startUUIDs, side) {
        const visited = new Set();
        const queue = [...startUUIDs];

        while (queue.length > 0) {
            const uuid = queue.shift();
            if (visited.has(uuid)) continue;
            visited.add(uuid);

            const source = this.state[side].scenes.find(s => s.uuid === uuid) ||
                this.state[side].sources.find(s => s.uuid === uuid);

            if (source) {
                const children = this.findDependencies(source);
                children.forEach(childUUID => queue.push(childUUID));
            }
        }
        return visited;
    },

    transferToB() {
        const aSel = this.state.selections.A;
        if (aSel.scenes.size === 0 && aSel.sources.size === 0) {
            alert("Select something in Collection A to transfer.");
            return;
        }

        if (!this.state.B.data) {
            alert("Please load Collection B first.");
            return;
        }

        // 1. Build Transfer Queue
        // We want to transfer everything selected, plus their dependencies.
        this.transferQueue = [];
        this.processedUUIDs = new Set(); // To avoid infinite recursion/duplicates

        // Helper to add to queue
        const addToQueue = (sourceObj) => {
            if (!sourceObj || this.processedUUIDs.has(sourceObj.uuid)) return;
            this.processedUUIDs.add(sourceObj.uuid);
            this.transferQueue.push(sourceObj);

            // Recursive Dependency Search
            this.findDependencies(sourceObj).forEach(depUUID => {
                const depSource = this.state.A.sources.find(s => s.uuid === depUUID) ||
                    this.state.A.scenes.find(s => s.uuid === depUUID);
                if (depSource) addToQueue(depSource);
            });
        };

        // Add Selected Scenes
        aSel.scenes.forEach(name => {
            const scene = this.state.A.scenes.find(s => s.name === name);
            if (scene) addToQueue(scene);
        });

        // Add Selected Sources
        aSel.sources.forEach(name => {
            const source = this.state.A.sources.find(s => s.name === name);
            if (source) addToQueue(source);
        });

        // 2. Start Processing
        this.processQueue();
    },

    findDependencies(source) {
        let deps = new Set();

        // 1. Scene Items (if it's a scene or group)
        if (source.settings && source.settings.items) {
            source.settings.items.forEach(item => {
                if (item.source_uuid) deps.add(item.source_uuid);
            });
        }

        // 2. Filters (often act as sources too, though less common to have UUIDs in standard obs, 
        // usually they are embedded. But if they reference files/assets, we are limited strictly to Source Node transfers)
        // Note: We are only transferring Source Nodes (scenes, inputs, etc). 

        return Array.from(deps);
    },

    async processQueue() {
        if (this.transferQueue.length === 0) {
            this.finalizeTransfer();
            return;
        }

        const item = this.transferQueue[0]; // Peek

        // Check for Conflicts in B
        const conflict = this.checkConflict(item);

        if (conflict) {
            this.showConflictModal(conflict, item);
            // Processing halts until user selects an action in the modal
        } else {
            // No conflict, just transfer
            this.executeTransfer(item, 'copy');
        }
    },

    checkConflict(item) {
        // 1. UUID Match
        const uuidMatch = (this.state.B.sources.concat(this.state.B.scenes)).find(s => s.uuid === item.uuid);
        if (uuidMatch) return { type: 'uuid', target: uuidMatch };

        // 2. Name Match
        const nameMatch = (this.state.B.sources.concat(this.state.B.scenes)).find(s => s.name === item.name);
        if (nameMatch) return { type: 'name', target: nameMatch };

        return null;
    },

    // Called by UI Modal
    resolveConflict(action) { // action: 'skip', 'overwrite', 'rename', 'relink'
        const item = this.transferQueue[0];
        document.getElementById('conflict-modal').classList.add('hidden');
        document.getElementById('modal-overlay').classList.add('hidden');

        this.executeTransfer(item, action);
    },

    executeTransfer(item, action) {
        this.transferQueue.shift(); // Remove current item

        const bData = this.state.B.data;

        // Maintain a map of renames/relinks for the final "Fix References" pass
        if (!this.renamedSourceMap) this.renamedSourceMap = {};

        if (action === 'skip') {
            console.log(`Skipping ${item.name}`);
        } else if (action === 'overwrite') {
            // Implementation for overwrite (complex, need to find and replace in array)
            // For MVP, we might treat overwrite as "Remove old, Add new"
            this.deleteFromB(item.uuid);
            this.addToB(item);
        } else if (action === 'copy') {
            this.addToB(item);
        } else if (action === 'rename') {
            // Create a copy with new name
            const newName = this.generateNewName(item.name);
            const newItem = JSON.parse(JSON.stringify(item));
            newItem.name = newName;

            this.renamedSourceMap[item.uuid] = { newName: newName, newUuid: item.uuid }; // Logic: UUID stays same for source, just name changes? 
            // WAIT. If we rename, it's a NEW source in B effectively if UUIDs differed?
            // Actually, 'rename' option occurs on Name Collision (different UUIDs).
            // So we are importing A_UUID as "Mic (1)".

            this.addToB(newItem);

            // We need to know that A_UUID is now mapped to "Mic (1)" (which still has A_UUID... wait)
            // OBS allows checking by Name mostly.

        } else if (action === 'relink') {
            // User says "Use B's existing source".
            // We don't transfer source. 
            // But we need to update any parent scenes in this queue to point to B's UUID instead of A's UUID.
            const existingB = (this.state.B.sources.concat(this.state.B.scenes)).find(s => s.name === item.name);
            if (existingB) {
                this.renamedSourceMap[item.uuid] = { newUuid: existingB.uuid }; // Map A_UUID -> B_UUID
            }
        }

        // Continue
        this.processQueue();
    },

    addToB(item) {
        // Deep copy
        const newItem = JSON.parse(JSON.stringify(item));

        // Add to sources list
        if (!this.state.B.data.sources) this.state.B.data.sources = [];
        this.state.B.data.sources.push(newItem);

        // If it's a scene, add to scene_order
        if (item.id === 'scene') {
            if (!this.state.B.data.scene_order) this.state.B.data.scene_order = [];
            this.state.B.data.scene_order.push({ name: item.name });
        }
    },

    deleteFromB(uuid) {
        const idx = this.state.B.data.sources.findIndex(s => s.uuid === uuid);
        if (idx > -1) this.state.B.data.sources.splice(idx, 1);
    },

    generateNewName(oldName) {
        let i = 1;
        let newName = `${oldName} (${i})`;
        while ((this.state.B.sources.concat(this.state.B.scenes)).find(s => s.name === newName)) {
            i++;
            newName = `${oldName} (${i})`;
        }
        return newName;
    },

    finalizeTransfer() {
        // 3. Post-Processing: Fix References
        // If we renamed sources or relinked them, we must check all transferred scenes
        // and update their items' names or reference UUIDs.

        // This is complex because we just pushed them to B. We should iterate B's sources,
        // specifically the ones we just added (or all of them to be safe/lazy).
        // Optimization: iterate only the scenes that were in our queue.

        // But simpler: Iterate all scenes in B. If they contain an item with a UUID in our map, fix it.
        const scenesInB = this.state.B.data.sources.filter(s => s.id === 'scene');

        scenesInB.forEach(scene => {
            if (scene.settings && scene.settings.items) {
                scene.settings.items.forEach(sceneItem => {
                    // Check if this item points to a source we handled
                    if (this.renamedSourceMap && this.renamedSourceMap[sceneItem.source_uuid]) {
                        const mapping = this.renamedSourceMap[sceneItem.source_uuid];

                        // Case 1: Relink (Map A_UUID -> B_UUID)
                        if (mapping.newUuid && mapping.newUuid !== sceneItem.source_uuid) {
                            sceneItem.source_uuid = mapping.newUuid;
                        }

                        // Case 2: Rename (Same UUID, new Name)
                        if (mapping.newName) {
                            sceneItem.name = mapping.newName;
                        }
                    }
                });
            }
        });

        // 4. Handle Target Scene Injection (Contextual Transfer)
        // If user selected sources + Target Scene, we need to inject them.
        if (this.state.selections.B.targetSceneId && this.state.selections.A.sources.size > 0 && this.state.selections.A.scenes.size === 0) {
            this.injectIntoTargetScene();
        }

        // Refresh UI
        this.processData('B');
        this.updateUI('B');
        alert("Transfer Complete!");
        this.renamedSourceMap = {}; // Clear
    },

    injectIntoTargetScene() {
        const targetSceneName = this.state.selections.B.targetSceneId;
        const targetScene = this.state.B.scenes.find(s => s.name === targetSceneName);
        if (!targetScene) return;

        // Iterate selected sources in A
        this.state.selections.A.sources.forEach(sourceName => {
            const sourceA = this.state.A.sources.find(s => s.name === sourceName);
            if (!sourceA) return;

            // We need to find the transferred version in B (it might be renamed)
            // Check map first
            let sourceB_UUID = sourceA.uuid;
            let sourceB_Name = sourceA.name;

            if (this.renamedSourceMap && this.renamedSourceMap[sourceA.uuid]) {
                if (this.renamedSourceMap[sourceA.uuid].newUuid) sourceB_UUID = this.renamedSourceMap[sourceA.uuid].newUuid;
                if (this.renamedSourceMap[sourceA.uuid].newName) sourceB_Name = this.renamedSourceMap[sourceA.uuid].newName;
            }

            // Create Scene Item
            const newItem = {
                name: sourceB_Name,
                source_uuid: sourceB_UUID,
                visible: true,
                locked: false,
                rot: 0,
                scale: { x: 1, y: 1 },
                pos: { x: 0, y: 0 },
                id: (targetScene.settings.items.length || 0) + 1, // Simple increment
                align: 5,
                bounds_type: 0,
                bounds_align: 0,
                bounds_crop: false
            };

            if (!targetScene.settings.items) targetScene.settings.items = [];
            targetScene.settings.items.push(newItem);
        });
    },

    showConflictModal(conflict, item) {
        const modal = document.getElementById('conflict-modal');
        const overlay = document.getElementById('modal-overlay');
        const msg = document.getElementById('conflict-msg');
        const actions = document.getElementById('conflict-actions');

        overlay.classList.remove('hidden');
        modal.classList.remove('hidden');

        actions.innerHTML = ''; // Clear buttons

        const createBtn = (label, action, colorClass = 'bg-indigo-light') => {
            const btn = document.createElement('button');
            btn.className = `w-full py-2 rounded font-bold text-sm ${colorClass} hover:opacity-90`;
            btn.textContent = label;
            btn.timeOut = 100;
            btn.onclick = () => this.resolveConflict(action);
            actions.appendChild(btn);
        };

        if (conflict.type === 'uuid') {
            msg.textContent = `Source "${item.name}" already exists in B (Same UUID).`;
            createBtn("Skip (Keep existing in B)", 'skip', 'bg-gray-600');
            createBtn("Overwrite B with A", 'overwrite', 'bg-red-500/50');
        } else if (conflict.type === 'name') {
            msg.textContent = `Source "${item.name}" already exists in B (Different UUID).`;
            createBtn("Smart Relink (Use B's version)", 'relink', 'bg-lime-neon text-primary');
            createBtn(`Rename incoming to "${item.name} (1)"`, 'rename', 'bg-indigo-light');
        }
    },

    exportCollection(side) {
        if (!this.state[side].data) return;
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(this.state[side].data, null, 4));
        const downloadAnchorNode = document.createElement('a');
        downloadAnchorNode.setAttribute("href", dataStr);
        // Use original filename with _edited suffix if modified, otherwise collection name
        const baseName = this.state[side].filename || this.state[side].name;
        const suffix = (side === 'B' && this.state.B.isModified) ? '_edited' : '';
        downloadAnchorNode.setAttribute("download", baseName + suffix + ".json");
        document.body.appendChild(downloadAnchorNode);
        downloadAnchorNode.click();
        downloadAnchorNode.remove();
    },

    // --- Drag and Drop Transfer ---

    handleDragStart(e, item, itemType) {
        this.state.dragData = { item, itemType, side: 'A' };
        e.target.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('text/plain', item.uuid);
    },

    handleSceneDragStart(e, scene) {
        this.state.dragData = { item: scene, itemType: 'full-scene', side: 'A' };
        e.target.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('text/plain', scene.uuid);
    },

    handleDragEnd(e) {
        e.target.classList.remove('dragging');
        this.state.dragData = null;
        // Remove any lingering drop-target highlights
        document.querySelectorAll('.drop-target').forEach(el => el.classList.remove('drop-target'));
    },

    handleDragOver(e, targetEl) {
        if (!this.state.dragData) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        targetEl.classList.add('drop-target');
    },

    handleDragLeave(e, targetEl) {
        targetEl.classList.remove('drop-target');
    },

    // Handle dragover for B's scene list (accepts both sources and full scenes)
    handleSceneListDragOver(e, targetEl) {
        if (!this.state.dragData) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        targetEl.classList.add('drop-target');
    },

    // Handle drop on B's scene list
    handleSceneListDrop(e, targetScene) {
        e.preventDefault();
        e.currentTarget.classList.remove('drop-target');

        if (!this.state.dragData) return;
        if (!this.state.B.data) {
            alert("Please load Collection B first.");
            return;
        }

        const { item, itemType } = this.state.dragData;

        if (itemType === 'full-scene') {
            // Transfer entire scene with all its sources
            this.transferFullSceneToB(item);
        } else {
            // Transfer source/group to the target scene
            this.transferItemToScene(item, itemType, targetScene);
        }

        this.state.dragData = null;
    },

    // Transfer an entire scene with all its sources to B
    // Only transfers selected sources (default: all sources are selected when scene is selected)
    transferFullSceneToB(scene) {
        this.debugLog(`=== TRANSFER SCENE: "${scene.name}" ===`, null, 'transfer');
        this.debugLogBState('BEFORE transfer');

        this.debugLog('Selected sources in A:', this.state.selections.A.sources, 'selection');

        this.saveSnapshot(`Transfer scene "${scene.name}"`);

        const itemsToTransfer = [];
        const processedUUIDs = new Set();
        const selectedSources = this.state.selections.A.sources;

        // Recursive function to add item and its dependencies
        // Dependencies are added FIRST so uuidMap is populated before parent scenes
        const addWithDeps = (item) => {
            if (processedUUIDs.has(item.uuid)) return;
            processedUUIDs.add(item.uuid);

            // Check if this item will be relinked (same name exists in B)
            // If so, we use B's version entirely - don't transfer A's dependencies
            const existingInB = this.state.B.data.sources.find(s => s.name === item.name);
            if (existingInB) {
                this.debugLog(`  Skipping deps for "${item.name}" - will relink to B's version`, null, 'info');
                itemsToTransfer.push(item); // Still add to list so we can track the relink
                return;
            }

            // Process dependencies FIRST (children before parents)
            const depUUIDs = this.findDependencies(item);
            depUUIDs.forEach(uuid => {
                const dep = this.state.A.sources.find(s => s.uuid === uuid) ||
                            this.state.A.scenes.find(s => s.uuid === uuid);
                if (dep) addWithDeps(dep);
            });

            // Then add the item itself
            itemsToTransfer.push(item);
        };

        // Get selected sources from the scene to transfer
        const sceneItems = scene.settings?.items || [];
        const sourcesToTransfer = [];

        sceneItems.forEach(sceneItem => {
            if (sceneItem.group_item_backup) return; // Skip group children
            const source = this.state.A.sources.find(s => s.uuid === sceneItem.source_uuid) ||
                           this.state.A.scenes.find(s => s.uuid === sceneItem.source_uuid);
            if (source && selectedSources.has(source.name)) {
                sourcesToTransfer.push(source);
            }
        });

        this.debugLog('Sources to transfer (from selection):', sourcesToTransfer.map(s => `${s.name} (${s.id})`), 'transfer');

        // Add each selected source with its dependencies
        sourcesToTransfer.forEach(source => addWithDeps(source));

        this.debugLog('Items to transfer (with deps):', itemsToTransfer.map(s => `${s.name} (${s.id})`), 'transfer');

        // Transfer all source items to B, building uuidMap for relinks
        const uuidMap = {};
        const addedItems = [];
        const relinkedItems = [];

        itemsToTransfer.forEach(item => {
            const result = this.addSourceToB(item, uuidMap);
            if (result.relinked) {
                uuidMap[item.uuid] = result.uuid;
                relinkedItems.push(item.name);
            } else if (result.isNew) {
                addedItems.push(item.name);
            }
        });

        this.debugLog('Added to B sources:', addedItems, 'success');
        this.debugLog('Relinked (already existed):', relinkedItems, 'info');

        // Now add the scene itself with only selected items
        const existingScene = this.state.B.data.sources.find(s => s.name === scene.name && s.id === 'scene');
        if (!existingScene) {
            const newScene = JSON.parse(JSON.stringify(scene));
            // Filter to only include selected items
            if (newScene.settings && newScene.settings.items) {
                newScene.settings.items = newScene.settings.items.filter(item => {
                    if (item.group_item_backup) return false;
                    const source = this.state.A.sources.find(s => s.uuid === item.source_uuid) ||
                                   this.state.A.scenes.find(s => s.uuid === item.source_uuid);
                    return source && selectedSources.has(source.name);
                });
                // Remap UUIDs in the scene items
                newScene.settings.items.forEach(sceneItem => {
                    if (sceneItem.source_uuid && uuidMap[sceneItem.source_uuid]) {
                        sceneItem.source_uuid = uuidMap[sceneItem.source_uuid];
                    }
                });
            }

            this.state.B.data.sources.push(newScene);
            this.state.newlyAddedUUIDs.add(scene.uuid);

            // Add to scene_order
            if (!this.state.B.data.scene_order) this.state.B.data.scene_order = [];
            this.state.B.data.scene_order.push({ name: scene.name });

            this.debugLog(`Scene "${scene.name}" added to scene_order`, null, 'success');
        } else {
            this.debugLog(`Scene "${scene.name}" already exists in B`, null, 'warn');
        }

        // Refresh B's UI
        this.processData('B');
        this.updateUI('B');

        this.debugLogBState('AFTER transfer');
        this.debugLog(`=== TRANSFER COMPLETE ===`, null, 'transfer');
    },

    // Transfer an entire scene with all its sources to B at a specific position
    // Only transfers selected sources (default: all sources are selected when scene is selected)
    transferFullSceneToBAtPosition(scene, position) {
        this.debugLog(`=== INSERT SCENE: "${scene.name}" at position ${position} ===`, null, 'transfer');
        this.debugLogBState('BEFORE transfer');

        this.debugLog('Selected sources in A:', this.state.selections.A.sources, 'selection');

        this.saveSnapshot(`Insert scene "${scene.name}"`);

        const itemsToTransfer = [];
        const processedUUIDs = new Set();
        const selectedSources = this.state.selections.A.sources;

        // Recursive function to add item and its dependencies
        // Dependencies are added FIRST so uuidMap is populated before parent scenes
        const addWithDeps = (item) => {
            if (processedUUIDs.has(item.uuid)) return;
            processedUUIDs.add(item.uuid);

            // Check if this item will be relinked (same name exists in B)
            // If so, we use B's version entirely - don't transfer A's dependencies
            const existingInB = this.state.B.data.sources.find(s => s.name === item.name);
            if (existingInB) {
                this.debugLog(`  Skipping deps for "${item.name}" - will relink to B's version`, null, 'info');
                itemsToTransfer.push(item); // Still add to list so we can track the relink
                return;
            }

            // Process dependencies FIRST (children before parents)
            const depUUIDs = this.findDependencies(item);
            depUUIDs.forEach(uuid => {
                const dep = this.state.A.sources.find(s => s.uuid === uuid) ||
                            this.state.A.scenes.find(s => s.uuid === uuid);
                if (dep) addWithDeps(dep);
            });

            // Then add the item itself
            itemsToTransfer.push(item);
        };

        // Get selected sources from the scene to transfer
        const sceneItems = scene.settings?.items || [];
        const sourcesToTransfer = [];

        sceneItems.forEach(sceneItem => {
            if (sceneItem.group_item_backup) return; // Skip group children
            const source = this.state.A.sources.find(s => s.uuid === sceneItem.source_uuid) ||
                           this.state.A.scenes.find(s => s.uuid === sceneItem.source_uuid);
            if (source && selectedSources.has(source.name)) {
                sourcesToTransfer.push(source);
            }
        });

        this.debugLog('Sources to transfer (from selection):', sourcesToTransfer.map(s => `${s.name} (${s.id})`), 'transfer');

        // Add each selected source with its dependencies
        sourcesToTransfer.forEach(source => addWithDeps(source));

        this.debugLog('Items to transfer (with deps):', itemsToTransfer.map(s => `${s.name} (${s.id})`), 'transfer');

        // Transfer all items to B, building uuidMap for relinks
        const uuidMap = {};
        const addedItems = [];
        const relinkedItems = [];

        itemsToTransfer.forEach(item => {
            // Check if already exists by UUID
            const existingByUUID = this.state.B.data.sources.find(s => s.uuid === item.uuid);
            if (existingByUUID) return;

            // Check if exists by name (different UUID) - relink
            const existingByName = this.state.B.data.sources.find(s => s.name === item.name);
            if (existingByName) {
                uuidMap[item.uuid] = existingByName.uuid;
                relinkedItems.push(item.name);
                return;
            }

            // Add new source with remapped internal references
            const newItem = JSON.parse(JSON.stringify(item));

            // Remap internal item references for scenes/groups
            if (newItem.settings && newItem.settings.items) {
                newItem.settings.items.forEach(sceneItem => {
                    if (sceneItem.source_uuid && uuidMap[sceneItem.source_uuid]) {
                        sceneItem.source_uuid = uuidMap[sceneItem.source_uuid];
                    }
                });
            }

            this.state.B.data.sources.push(newItem);
            this.state.newlyAddedUUIDs.add(item.uuid);
            addedItems.push(item.name);
        });

        this.debugLog('Added to B sources:', addedItems, 'success');
        this.debugLog('Relinked (already existed):', relinkedItems, 'info');

        // Create the new scene with only selected items, and add at position
        const existingScene = this.state.B.data.sources.find(s => s.name === scene.name && s.id === 'scene');
        if (!existingScene) {
            const newScene = JSON.parse(JSON.stringify(scene));
            // Filter to only include selected items
            if (newScene.settings && newScene.settings.items) {
                newScene.settings.items = newScene.settings.items.filter(item => {
                    if (item.group_item_backup) return false;
                    const source = this.state.A.sources.find(s => s.uuid === item.source_uuid) ||
                                   this.state.A.scenes.find(s => s.uuid === item.source_uuid);
                    return source && selectedSources.has(source.name);
                });
                // Remap UUIDs in the scene items
                newScene.settings.items.forEach(sceneItem => {
                    if (sceneItem.source_uuid && uuidMap[sceneItem.source_uuid]) {
                        sceneItem.source_uuid = uuidMap[sceneItem.source_uuid];
                    }
                });
            }

            this.state.B.data.sources.push(newScene);
            this.state.newlyAddedUUIDs.add(scene.uuid);

            // Add to scene_order at the specified position
            if (!this.state.B.data.scene_order) this.state.B.data.scene_order = [];
            this.state.B.data.scene_order.splice(position, 0, { name: scene.name });

            this.debugLog(`Scene "${scene.name}" added to scene_order at position ${position}`, null, 'success');
        } else {
            this.debugLog(`Scene "${scene.name}" already exists in B`, null, 'warn');
        }

        // Refresh B's UI
        this.processData('B');
        this.updateUI('B');

        this.debugLogBState('AFTER transfer');
        this.debugLog(`=== INSERT COMPLETE ===`, null, 'transfer');
    },

    // Merge selected sources from A scene into B scene
    mergeSelectedSourcesToScene(sourceScene, targetScene) {
        if (!this.state.B.data) {
            alert("Please load Collection B first.");
            return;
        }

        this.saveSnapshot(`Merge sources into "${targetScene.name}"`);

        // Get selected sources from A (can include referenced scenes)
        const selectedSourceNames = this.state.selections.A.sources;

        // Get the source scene's items
        const sceneItems = sourceScene.settings?.items || [];

        // Determine which items to transfer:
        // If sources are selected, only transfer those
        // If no sources selected, transfer all items from the scene
        let itemsToMerge = [];

        if (selectedSourceNames.size > 0) {
            // Only transfer selected items
            sceneItems.forEach(sceneItem => {
                const source = this.state.A.sources.find(s => s.uuid === sceneItem.source_uuid) ||
                               this.state.A.scenes.find(s => s.uuid === sceneItem.source_uuid);
                if (source && selectedSourceNames.has(source.name)) {
                    itemsToMerge.push(source);
                }
            });
        } else {
            // No selection - transfer all items from the scene
            sceneItems.forEach(sceneItem => {
                const source = this.state.A.sources.find(s => s.uuid === sceneItem.source_uuid) ||
                               this.state.A.scenes.find(s => s.uuid === sceneItem.source_uuid);
                if (source) {
                    itemsToMerge.push(source);
                }
            });
        }

        if (itemsToMerge.length === 0) {
            alert("No sources to merge. Select sources in A first, or the scene has no items.");
            return;
        }

        // Transfer each source and add to target scene
        const targetSceneInB = this.state.B.data.sources.find(s => s.uuid === targetScene.uuid);
        if (!targetSceneInB) return;

        if (!targetSceneInB.settings) targetSceneInB.settings = {};
        if (!targetSceneInB.settings.items) targetSceneInB.settings.items = [];

        itemsToMerge.forEach(source => {
            // Transfer source with dependencies
            const itemsToTransfer = [];
            const processedUUIDs = new Set();

            // Dependencies are added FIRST so uuidMap is populated before parent scenes
            const addWithDeps = (item) => {
                if (processedUUIDs.has(item.uuid)) return;
                processedUUIDs.add(item.uuid);

                // Check if this item will be relinked (same name exists in B)
                // If so, we use B's version entirely - don't transfer A's dependencies
                const existingInB = this.state.B.data.sources.find(s => s.name === item.name);
                if (existingInB) {
                    itemsToTransfer.push(item); // Still add to list so we can track the relink
                    return;
                }

                // Process dependencies FIRST (children before parents)
                const depUUIDs = this.findDependencies(item);
                depUUIDs.forEach(uuid => {
                    const dep = this.state.A.sources.find(s => s.uuid === uuid) ||
                                this.state.A.scenes.find(s => s.uuid === uuid);
                    if (dep) addWithDeps(dep);
                });

                // Then add the item itself
                itemsToTransfer.push(item);
            };

            addWithDeps(source);

            // Add sources to B, building uuidMap for relinks
            const uuidMap = {};
            itemsToTransfer.forEach(item => {
                const result = this.addSourceToB(item, uuidMap);
                if (result.relinked) {
                    uuidMap[item.uuid] = result.uuid;
                }
            });

            // Add item to target scene
            const finalUUID = uuidMap[source.uuid] || source.uuid;
            const alreadyInScene = targetSceneInB.settings.items.some(i => i.source_uuid === finalUUID);

            if (!alreadyInScene) {
                const newSceneItem = {
                    name: source.name,
                    source_uuid: finalUUID,
                    visible: true,
                    locked: false,
                    rot: 0,
                    scale: { x: 1, y: 1 },
                    pos: { x: 0, y: 0 },
                    id: targetSceneInB.settings.items.length + 1,
                    align: 5,
                    bounds_type: 0,
                    bounds_align: 0,
                    bounds_crop: false
                };
                // Add to end (top of display)
                targetSceneInB.settings.items.push(newSceneItem);
            }
        });

        // Refresh B's UI
        this.processData('B');
        this.updateUI('B');
    },

    // --- Scene Reorder Handlers for B ---

    handleSceneReorderDragStart(e, scene, index) {
        this.debugLog(`Drag start: "${scene.name}" at index ${index}`, null, 'info');
        this.state.sceneReorderDragData = { scene, index };
        e.target.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', index.toString());
    },

    handleSceneReorderDragEnd(e) {
        e.target.classList.remove('dragging');
        document.querySelectorAll('.reorder-above, .reorder-below').forEach(el => {
            el.classList.remove('reorder-above', 'reorder-below');
        });
        // Clear after a short delay to allow drop handler to process first
        setTimeout(() => {
            this.state.sceneReorderDragData = null;
        }, 100);
    },

    handleSceneDragOver(e, targetEl, targetIndex) {
        // Handle either transfer from A or reorder within B
        if (!this.state.dragData && !this.state.sceneReorderDragData) return;
        e.preventDefault();

        const rect = targetEl.getBoundingClientRect();
        const relativeY = e.clientY - rect.top;
        const height = rect.height;

        // Clear all drop indicators
        targetEl.classList.remove('reorder-above', 'reorder-below', 'drop-target', 'drop-merge');

        if (this.state.dragData && this.state.dragData.itemType === 'full-scene') {
            // Dragging a scene from A - three zones: top 25%, middle 50%, bottom 25%
            e.dataTransfer.dropEffect = 'copy';

            if (relativeY < height * 0.25) {
                targetEl.classList.add('reorder-above');
            } else if (relativeY > height * 0.75) {
                targetEl.classList.add('reorder-below');
            } else {
                // Middle zone - merge selected sources into this scene
                targetEl.classList.add('drop-merge');
            }
        } else if (this.state.dragData) {
            // Dragging a source/group from A
            e.dataTransfer.dropEffect = 'copy';
            targetEl.classList.add('drop-target');
        } else {
            // Reordering within B
            e.dataTransfer.dropEffect = 'move';
            const midY = height / 2;
            if (relativeY < midY) {
                targetEl.classList.add('reorder-above');
            } else {
                targetEl.classList.add('reorder-below');
            }
        }
    },

    handleSceneDragLeave(e, targetEl) {
        targetEl.classList.remove('reorder-above', 'reorder-below', 'drop-target', 'drop-merge');
    },

    handleSceneDrop(e, targetScene, targetIndex) {
        e.preventDefault();
        e.currentTarget.classList.remove('reorder-above', 'reorder-below', 'drop-target', 'drop-merge');

        this.debugLog(`Drop on: "${targetScene.name}" at index ${targetIndex}`, { dragData: !!this.state.dragData, reorderData: !!this.state.sceneReorderDragData }, 'info');

        // Handle transfer from A
        if (this.state.dragData) {
            const { item, itemType } = this.state.dragData;

            if (itemType === 'full-scene') {
                // Determine which zone was dropped on
                const rect = e.currentTarget.getBoundingClientRect();
                const relativeY = e.clientY - rect.top;
                const height = rect.height;

                if (relativeY < height * 0.25) {
                    // Drop above - insert scene before target
                    this.transferFullSceneToBAtPosition(item, targetIndex);
                } else if (relativeY > height * 0.75) {
                    // Drop below - insert scene after target
                    this.transferFullSceneToBAtPosition(item, targetIndex + 1);
                } else {
                    // Drop on center - merge selected sources from A scene into B scene
                    this.mergeSelectedSourcesToScene(item, targetScene);
                }
            } else {
                this.transferItemToScene(item, itemType, targetScene);
            }
            this.state.dragData = null;
            return;
        }

        // Handle reorder within B
        if (this.state.sceneReorderDragData) {
            const { scene, index: fromIndex } = this.state.sceneReorderDragData;

            // Determine insert position based on where mouse was
            const rect = e.currentTarget.getBoundingClientRect();
            const midY = rect.top + rect.height / 2;
            let toIndex = targetIndex;
            if (e.clientY >= midY) {
                toIndex = targetIndex + 1;
            }

            this.debugLog(`Reorder: "${scene.name}" from ${fromIndex} to ${toIndex}`, null, 'info');

            // Don't do anything if dropping on itself
            if (fromIndex === toIndex || fromIndex === toIndex - 1) {
                this.debugLog(`Reorder cancelled: same position`, null, 'warn');
                this.state.sceneReorderDragData = null;
                return;
            }

            this.saveSnapshot(`Reorder scene "${scene.name}"`);

            // Work with the displayed scenes array (already sorted, with ⚙️ at end)
            // But we need to account for hidden ⚙️ scenes if showUtilityScenes is off
            let visibleScenes = this.state.B.scenes;
            if (!this.state.showUtilityScenes) {
                visibleScenes = visibleScenes.filter(s => !s.name.startsWith('⚙️'));
            }

            this.debugLog(`Visible scenes: ${visibleScenes.length}, from: ${fromIndex}, to: ${toIndex}`, null, 'info');
            this.debugLog(`Moving: "${visibleScenes[fromIndex]?.name}"`, null, 'info');

            // Reorder in the visible scenes array
            const [movedScene] = visibleScenes.splice(fromIndex, 1);
            if (fromIndex < toIndex) {
                toIndex--;
            }
            visibleScenes.splice(toIndex, 0, movedScene);

            // Rebuild scene_order from the reordered visible scenes + hidden utility scenes
            const utilityScenes = this.state.B.scenes.filter(s => s.name.startsWith('⚙️'));
            const newOrder = visibleScenes.map(s => ({ name: s.name }));
            if (!this.state.showUtilityScenes) {
                // Add back utility scenes at the end
                utilityScenes.forEach(s => newOrder.push({ name: s.name }));
            }
            this.state.B.data.scene_order = newOrder;

            this.debugLog(`Reordered "${movedScene?.name}" to position ${toIndex}`, null, 'success');

            this.state.sceneReorderDragData = null;
            this.processData('B');
            this.updateUI('B');
        }
    },

    handleDrop(e, targetScene) {
        e.preventDefault();
        e.currentTarget.classList.remove('drop-target');

        if (!this.state.dragData) return;
        if (!this.state.B.data) {
            alert("Please load Collection B first.");
            return;
        }

        const { item, itemType } = this.state.dragData;
        this.transferItemToScene(item, itemType, targetScene);
        this.state.dragData = null;
    },

    transferItemToScene(sourceItem, itemType, targetScene) {
        this.saveSnapshot(`Add "${sourceItem.name}" to "${targetScene.name}"`);

        // Build list of items to transfer (source + dependencies)
        // We need dependencies first so uuidMap is populated before parent scenes are added
        const itemsToTransfer = [];
        const processedUUIDs = new Set();

        const addWithDeps = (item) => {
            if (processedUUIDs.has(item.uuid)) return;
            processedUUIDs.add(item.uuid);

            // Process dependencies FIRST (children before parents)
            const depUUIDs = this.findDependencies(item);
            depUUIDs.forEach(uuid => {
                const dep = this.state.A.sources.find(s => s.uuid === uuid) ||
                            this.state.A.scenes.find(s => s.uuid === uuid);
                if (dep) addWithDeps(dep);
            });

            // Then add the item itself (after its dependencies)
            itemsToTransfer.push(item);
        };

        addWithDeps(sourceItem);

        // Transfer each item to B (add to sources if not exists)
        // Dependencies are processed first, so uuidMap is built before parent scenes
        const uuidMap = {}; // Maps A UUIDs to B UUIDs (for relinks)

        itemsToTransfer.forEach(item => {
            const result = this.addSourceToB(item, uuidMap);
            if (result.relinked) {
                uuidMap[item.uuid] = result.uuid;
            }
        });

        // Add the dragged item to target scene's items list
        const targetSceneInB = this.state.B.data.sources.find(s => s.uuid === targetScene.uuid);
        if (targetSceneInB) {
            if (!targetSceneInB.settings) targetSceneInB.settings = {};
            if (!targetSceneInB.settings.items) targetSceneInB.settings.items = [];

            // Check if already in scene
            const finalUUID = uuidMap[sourceItem.uuid] || sourceItem.uuid;
            const alreadyInScene = targetSceneInB.settings.items.some(i => i.source_uuid === finalUUID);

            if (!alreadyInScene) {
                const newSceneItem = {
                    name: sourceItem.name,
                    source_uuid: finalUUID,
                    visible: true,
                    locked: false,
                    rot: 0,
                    scale: { x: 1, y: 1 },
                    pos: { x: 0, y: 0 },
                    id: targetSceneInB.settings.items.length + 1,
                    align: 5,
                    bounds_type: 0,
                    bounds_align: 0,
                    bounds_crop: false
                };
                targetSceneInB.settings.items.push(newSceneItem);
            }
        }

        // Refresh B's UI
        this.processData('B');
        this.updateUI('B');
    },

    // addToSceneOrder: if true, scenes will be added to scene_order (root list)
    // Dependencies should pass false to avoid cluttering the root scene list
    addSourceToB(item, uuidMap = {}, addToSceneOrder = false) {
        // Check if already exists by UUID
        const existingByUUID = this.state.B.data.sources.find(s => s.uuid === item.uuid);
        if (existingByUUID) {
            return { relinked: false, uuid: item.uuid };
        }

        // Check if exists by name (different UUID)
        const existingByName = this.state.B.data.sources.find(s => s.name === item.name);
        if (existingByName) {
            // Relink to existing - map A's UUID to B's UUID
            return { relinked: true, uuid: existingByName.uuid };
        }

        // Add new source
        const newItem = JSON.parse(JSON.stringify(item));

        // If this is a scene or group, remap its internal item references to use B's UUIDs
        if (newItem.settings && newItem.settings.items) {
            newItem.settings.items.forEach(sceneItem => {
                if (sceneItem.source_uuid && uuidMap[sceneItem.source_uuid]) {
                    sceneItem.source_uuid = uuidMap[sceneItem.source_uuid];
                }
            });
        }

        this.state.B.data.sources.push(newItem);

        // Track as newly added
        this.state.newlyAddedUUIDs.add(item.uuid);

        // If it's a scene AND we should add to scene_order (not just a dependency)
        if (item.id === 'scene' && addToSceneOrder) {
            if (!this.state.B.data.scene_order) this.state.B.data.scene_order = [];
            this.state.B.data.scene_order.push({ name: item.name });
        }

        return { relinked: false, uuid: item.uuid, isNew: true };
    },

    // --- Remove from Scene ---

    removeFromScene(uuid, e) {
        e.stopPropagation();
        const targetSceneName = this.state.selections.B.targetSceneId;
        if (!targetSceneName) return;

        const scene = this.state.B.data.sources.find(s => s.name === targetSceneName && s.id === 'scene');
        if (!scene || !scene.settings || !scene.settings.items) return;

        const index = scene.settings.items.findIndex(item => item.source_uuid === uuid);
        if (index > -1) {
            scene.settings.items.splice(index, 1);
            this.processData('B');
            this.updateUI('B');
        }
    },

    // --- Reorder Drag and Drop ---

    handleReorderDragStart(e, item, index) {
        this.state.reorderDragData = { item, index };
        e.target.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', index.toString());
    },

    handleReorderDragEnd(e) {
        e.target.classList.remove('dragging');
        this.state.reorderDragData = null;
        document.querySelectorAll('.reorder-above, .reorder-below').forEach(el => {
            el.classList.remove('reorder-above', 'reorder-below');
        });
    },

    // --- Unified Source Drag Handlers (handles both A->B transfers and B reordering) ---

    handleSourceDragOver(e, targetEl, targetIndex) {
        // Handle either transfer from A or reorder within B
        if (!this.state.dragData && !this.state.reorderDragData) return;
        e.preventDefault();

        if (this.state.dragData) {
            e.dataTransfer.dropEffect = 'copy';
        } else {
            e.dataTransfer.dropEffect = 'move';
        }

        // Determine if dropping above or below based on mouse position
        const rect = targetEl.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;

        targetEl.classList.remove('reorder-above', 'reorder-below');
        if (e.clientY < midY) {
            targetEl.classList.add('reorder-above');
        } else {
            targetEl.classList.add('reorder-below');
        }
    },

    handleSourceDragLeave(e, targetEl) {
        targetEl.classList.remove('reorder-above', 'reorder-below');
    },

    handleSourceDrop(e, targetIndex) {
        e.preventDefault();
        e.currentTarget.classList.remove('reorder-above', 'reorder-below');

        const targetSceneName = this.state.selections.B.targetSceneId;
        if (!targetSceneName) return;

        const scene = this.state.B.data.sources.find(s => s.name === targetSceneName && s.id === 'scene');
        if (!scene || !scene.settings || !scene.settings.items) return;

        // Determine insert position based on where mouse was
        const rect = e.currentTarget.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        const insertAbove = e.clientY < midY;

        // Handle transfer from A
        if (this.state.dragData) {
            const { item, itemType } = this.state.dragData;
            this.transferItemToSceneAtPosition(item, itemType, scene, targetIndex, insertAbove);
            this.state.dragData = null;
            return;
        }

        // Handle reorder within B
        if (this.state.reorderDragData) {
            const { item: reorderItem, index: fromIndex } = this.state.reorderDragData;

            let toIndex = targetIndex;
            if (!insertAbove) {
                toIndex = targetIndex; // Insert after (in array terms, before due to reverse)
            } else {
                toIndex = targetIndex + 1; // Insert before (in array terms, after due to reverse)
            }

            // Don't do anything if dropping on itself
            if (fromIndex === toIndex || fromIndex === toIndex - 1) {
                this.state.reorderDragData = null;
                return;
            }

            this.saveSnapshot(`Reorder "${reorderItem.name}" in "${targetSceneName}"`);

            // Perform the reorder in the items array
            const items = scene.settings.items;
            const [movedItem] = items.splice(fromIndex, 1);

            // Adjust target index if needed after removal
            if (fromIndex < toIndex) {
                toIndex--;
            }

            items.splice(toIndex, 0, movedItem);

            this.state.reorderDragData = null;
            this.processData('B');
            this.updateUI('B');
        }
    },

    transferItemToSceneAtPosition(sourceItem, itemType, targetScene, targetIndex, insertAbove) {
        this.saveSnapshot(`Add "${sourceItem.name}" to "${targetScene.name}"`);

        // Build list of items to transfer (source + dependencies)
        // Dependencies are added FIRST so uuidMap is populated before parent scenes
        const itemsToTransfer = [];
        const processedUUIDs = new Set();

        const addWithDeps = (item) => {
            if (processedUUIDs.has(item.uuid)) return;
            processedUUIDs.add(item.uuid);

            // Process dependencies FIRST (children before parents)
            const depUUIDs = this.findDependencies(item);
            depUUIDs.forEach(uuid => {
                const dep = this.state.A.sources.find(s => s.uuid === uuid) ||
                            this.state.A.scenes.find(s => s.uuid === uuid);
                if (dep) addWithDeps(dep);
            });

            // Then add the item itself
            itemsToTransfer.push(item);
        };

        addWithDeps(sourceItem);

        // Transfer each item to B (add to sources if not exists)
        const uuidMap = {};

        itemsToTransfer.forEach(item => {
            const result = this.addSourceToB(item, uuidMap);
            if (result.relinked) {
                uuidMap[item.uuid] = result.uuid;
            }
        });

        // Add the dragged item to target scene at specific position
        if (!targetScene.settings) targetScene.settings = {};
        if (!targetScene.settings.items) targetScene.settings.items = [];

        const finalUUID = uuidMap[sourceItem.uuid] || sourceItem.uuid;
        const alreadyInScene = targetScene.settings.items.some(i => i.source_uuid === finalUUID);

        if (!alreadyInScene) {
            const newSceneItem = {
                name: sourceItem.name,
                source_uuid: finalUUID,
                visible: true,
                locked: false,
                rot: 0,
                scale: { x: 1, y: 1 },
                pos: { x: 0, y: 0 },
                id: targetScene.settings.items.length + 1,
                align: 5,
                bounds_type: 0,
                bounds_align: 0,
                bounds_crop: false
            };

            // Calculate insertion index (accounting for reversed display)
            let insertIndex = targetIndex;
            if (!insertAbove) {
                insertIndex = targetIndex; // After in display = before in array (reversed)
            } else {
                insertIndex = targetIndex + 1; // Before in display = after in array (reversed)
            }

            targetScene.settings.items.splice(insertIndex, 0, newSceneItem);
        }

        // Refresh B's UI
        this.processData('B');
        this.updateUI('B');
    },

    // --- Sources List Container Drop Zone ---

    setupSourcesListDropZone() {
        const listEl = document.getElementById('list-sources-B');
        if (!listEl) return;

        listEl.addEventListener('dragover', (e) => {
            if (!this.state.dragData) return;
            // Only handle if dropping on the list itself (not on items)
            if (e.target === listEl || e.target.closest('ul') === listEl && !e.target.closest('li')) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                listEl.classList.add('drop-target');
            }
        });

        listEl.addEventListener('dragleave', (e) => {
            if (e.target === listEl) {
                listEl.classList.remove('drop-target');
            }
        });

        listEl.addEventListener('drop', (e) => {
            listEl.classList.remove('drop-target');
            // Only handle if dropping on the list itself (at the end)
            if (e.target !== listEl && e.target.closest('li')) return;

            if (!this.state.dragData) return;
            e.preventDefault();

            const targetSceneName = this.state.selections.B.targetSceneId;
            if (!targetSceneName) {
                alert('Please select a scene in B first.');
                return;
            }

            const scene = this.state.B.data.sources.find(s => s.name === targetSceneName && s.id === 'scene');
            if (!scene) return;

            const { item, itemType } = this.state.dragData;
            // Insert at end of array (top of display due to reverse)
            const insertIndex = scene.settings?.items?.length || 0;
            this.transferItemToSceneAtPosition(item, itemType, scene, insertIndex, false);
            this.state.dragData = null;
        });
    },

    // --- B Scenes List Drop Zone (for dropping full scenes from A) ---

    setupScenesListDropZone() {
        const listEl = document.getElementById('list-scenes-B');
        if (!listEl) return;

        listEl.addEventListener('dragover', (e) => {
            if (!this.state.dragData) return;
            // Only accept full-scene drags on the list container
            if (this.state.dragData.itemType !== 'full-scene') return;
            if (e.target === listEl || (e.target.closest('ul') === listEl && !e.target.closest('li'))) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                listEl.classList.add('drop-target');
            }
        });

        listEl.addEventListener('dragleave', (e) => {
            if (e.target === listEl) {
                listEl.classList.remove('drop-target');
            }
        });

        listEl.addEventListener('drop', (e) => {
            listEl.classList.remove('drop-target');
            // Only handle if dropping on the list itself (not on scene items)
            if (e.target !== listEl && e.target.closest('li')) return;

            if (!this.state.dragData) return;
            if (this.state.dragData.itemType !== 'full-scene') return;
            e.preventDefault();

            if (!this.state.B.data) {
                alert("Please load Collection B first.");
                return;
            }

            const { item } = this.state.dragData;
            this.transferFullSceneToB(item);
            this.state.dragData = null;
        });
    }
};

document.addEventListener('DOMContentLoaded', () => app.init());
