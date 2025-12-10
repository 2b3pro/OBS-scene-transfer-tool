
const app = {
    state: {
        A: { data: null, scenes: [], sources: [], filterScenes: '', filterSources: '' },
        B: { data: null, scenes: [], sources: [], filterScenes: '', filterSources: '' },
        selections: {
            A: { scenes: new Set(), sources: new Set() },
            B: { targetSceneId: null }
        }
    },

    init() {
        this.setupDragDrop('A');
        this.setupDragDrop('B');
        this.setupFileInput('A');
        this.setupFileInput('B');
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
            this.processData(side);

            this.updateUI(side);
        } catch (err) {
            console.error(err);
            alert("Error parsing file: " + err.message);
        }
    },

    processData(side) {
        const data = this.state[side].data;
        const allSources = data.sources || [];

        // Separate Scenes from Sources
        // In OBS, scenes are also sources but with id='scene'
        this.state[side].scenes = allSources.filter(s => s.id === 'scene');
        this.state[side].sources = allSources.filter(s => s.id !== 'scene');

        // Sort alphabetically
        const sortFn = (a, b) => a.name.localeCompare(b.name);
        this.state[side].scenes.sort(sortFn);
        this.state[side].sources.sort(sortFn);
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
        this.renderList(side, 'sources');
    },

    renderList(side, type) {
        const listEl = document.getElementById(`list-${type}-${side}`);
        listEl.innerHTML = '';

        const filterVal = (side === 'A' ? this.state.A : this.state.B)[type === 'scenes' ? 'filterScenes' : 'filterSources'].toLowerCase();
        let items = this.state[side][type];

        if (filterVal) {
            items = items.filter(i => i.name.toLowerCase().includes(filterVal));
        }

        items.forEach(item => {
            const li = document.createElement('li');
            li.className = "flex items-center gap-3 border-b border-white/5 px-3 py-2 cursor-pointer hover:bg-white/5 transition-colors";

            const isSelected = type === 'scenes' ? this.state.selections[side].scenes.has(item.name) :
                type === 'sources' ? this.state.selections[side].sources.has(item.name) : false;

            // For B Scenes, we only allow single selection (Target Node)
            const isTarget = side === 'B' && type === 'scenes' && this.state.selections.B.targetSceneId === item.name;

            let checkboxHtml = '';

            if (side === 'A') {
                checkboxHtml = `<input type="checkbox" ${isSelected ? 'checked' : ''} class="checkbox-custom h-4 w-4 bg-transparent border-gray-500 rounded focus:ring-lime-neon text-lime-neon">`;
            } else if (side === 'B' && type === 'scenes') {
                checkboxHtml = `<input type="radio" name="target-scene" ${isTarget ? 'checked' : ''} class="h-4 w-4 bg-transparent border-gray-500 text-lime-neon focus:ring-lime-neon">`;
            }

            li.innerHTML = `
                ${checkboxHtml}
                <span class="text-xs truncate flex-1 text-gray-300 select-none">${item.name}</span>
                <button class="opacity-0 group-hover:opacity-100 text-red-400 hover:text-red-300" onclick="app.deleteItem('${side}', '${type}', '${item.name}', event)">
                    <span class="material-symbols-outlined text-[16px]">delete</span>
                </button>
            `;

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

    toggleSelection(side, type, id) {
        const set = this.state.selections[side][type];
        if (set.has(id)) set.delete(id);
        else set.add(id);
        this.renderList(side, type);
    },

    setTargetScene(id) {
        if (this.state.selections.B.targetSceneId === id) {
            this.state.selections.B.targetSceneId = null; // Toggle off
        } else {
            this.state.selections.B.targetSceneId = id;
        }
        this.renderList('B', 'scenes');
    },

    selectAllScenes(side) {
        this.state[side].scenes.forEach(s => this.state.selections[side].scenes.add(s.name));
        this.renderList(side, 'scenes');
    },
    deselectAllScenes(side) {
        this.state.selections[side].scenes.clear();
        this.renderList(side, 'scenes');
    },
    selectAllSources(side) {
        this.state[side].sources.forEach(s => this.state.selections[side].sources.add(s.name));
        this.renderList(side, 'sources');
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

    resetCollection(side) {
        this.state[side].data = null;
        this.state[side].scenes = [];
        this.state[side].sources = [];
        this.state.selections[side].scenes.clear();
        this.state.selections[side].sources.clear();
        this.updateUI(side);
    },

    deleteItem(side, type, name, e) {
        e.stopPropagation();
        if (!confirm(`Delete "${name}" from the list? (This cannot be undone for the session)`)) return;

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

        this.processData(side);
        this.updateUI(side);
    },


    // --- Transfer Logic ---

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
        downloadAnchorNode.setAttribute("download", this.state[side].name + "_edited.json");
        document.body.appendChild(downloadAnchorNode);
        downloadAnchorNode.click();
        downloadAnchorNode.remove();
    }
};

document.addEventListener('DOMContentLoaded', () => app.init());
