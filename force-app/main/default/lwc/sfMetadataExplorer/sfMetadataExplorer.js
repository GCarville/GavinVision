import { LightningElement, api, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { buildCsvString, downloadTextFile, formatFieldTypeBadge } from 'c/orgCockpitService';

export default class SfMetadataExplorer extends LightningElement {
    _bridgeReady = false;
    _isActiveTab = false;
    _getObjectDescribeFn;

    @api
    get bridgeReady() {
        return this._bridgeReady;
    }
    set bridgeReady(val) {
        this._bridgeReady = Boolean(val);
        this.maybeDescribeInitialObject();
    }

    @api
    get isActiveTab() {
        return this._isActiveTab;
    }
    set isActiveTab(val) {
        const next = Boolean(val);
        const becameActive = next && !this._isActiveTab;
        this._isActiveTab = next;
        if (becameActive) {
            this.maybeDescribeInitialObject();
        }
    }

    @api
    get getObjectDescribeFn() {
        return this._getObjectDescribeFn;
    }
    set getObjectDescribeFn(fn) {
        this._getObjectDescribeFn = fn;
        this.maybeDescribeInitialObject();
    }

    maybeDescribeInitialObject() {
        if (
            this._bridgeReady &&
            this._isActiveTab &&
            typeof this._getObjectDescribeFn === 'function' &&
            !this.objectMetadata &&
            this.selectedMetaObjectName &&
            !this.isDescribingObject
        ) {
            this.describeSelectedMetadataObject(this.selectedMetaObjectName);
        }
    }

    @api allObjectsList = [];

    @track objectSearchTerm = '';
    @track objCustomOnly = false;
    @track selectedMetaObjectName = 'Account';
    @track isDescribingObject = false;
    @track objectMetadata = null;
    @track metaSubTab = 'fields';
    @track metaFieldFilter = '';

    _describeSeq = 0;
    _filteredObjectsCache = null;
    _filteredMetaFieldsCache = null;

    @api
    selectObject(objectName) {
        if (!objectName) return Promise.resolve();
        this.selectedMetaObjectName = objectName;
        return this.describeSelectedMetadataObject(objectName);
    }

    @api
    getWorkspaceSnapshot() {
        return {
            selectedMetaObjectName: this.selectedMetaObjectName || 'Account',
            objectSearchTerm: this.objectSearchTerm || '',
            objCustomOnly: Boolean(this.objCustomOnly),
            metaSubTab: this.metaSubTab || 'fields',
            metaFieldFilter: this.metaFieldFilter || ''
        };
    }

    @api
    restoreWorkspaceSnapshot(snapshot) {
        if (!snapshot || typeof snapshot !== 'object') return;
        if (typeof snapshot.objectSearchTerm === 'string') {
            this.objectSearchTerm = snapshot.objectSearchTerm;
        }
        if (typeof snapshot.objCustomOnly === 'boolean') {
            this.objCustomOnly = snapshot.objCustomOnly;
        }
        if (typeof snapshot.metaSubTab === 'string' && snapshot.metaSubTab) {
            this.metaSubTab = snapshot.metaSubTab;
        }
        if (typeof snapshot.metaFieldFilter === 'string') {
            this.metaFieldFilter = snapshot.metaFieldFilter;
        }
        if (typeof snapshot.selectedMetaObjectName === 'string' && snapshot.selectedMetaObjectName) {
            const changed = snapshot.selectedMetaObjectName !== this.selectedMetaObjectName;
            this.selectedMetaObjectName = snapshot.selectedMetaObjectName;
            if (changed) {
                this.objectMetadata = null;
            }
            if (this._bridgeReady) {
                this.describeSelectedMetadataObject(this.selectedMetaObjectName);
            }
        }
    }

    handleObjectSearchChange(event) {
        this.objectSearchTerm = event.target.value;
    }

    handleToggleObjCustomOnly() {
        this.objCustomOnly = !this.objCustomOnly;
    }

    get chipObjCustomOnlyClass() {
        return `filter-chip ${this.objCustomOnly ? 'active' : ''}`;
    }

    get filteredObjectsList() {
        const cache = this._filteredObjectsCache;
        if (
            cache &&
            cache.allObjectsList === this.allObjectsList &&
            cache.objectSearchTerm === this.objectSearchTerm &&
            cache.objCustomOnly === this.objCustomOnly &&
            cache.selectedMetaObjectName === this.selectedMetaObjectName
        ) {
            return cache.result;
        }
        const q = (this.objectSearchTerm || '').trim().toLowerCase();
        const source = this.allObjectsList || [];
        const result = [];
        for (let i = 0; i < source.length; i++) {
            const o = source[i];
            if (this.objCustomOnly && !o.custom) continue;
            if (
                q &&
                !o.name.toLowerCase().includes(q) &&
                !(o.label && o.label.toLowerCase().includes(q)) &&
                !(o.keyPrefix && o.keyPrefix.toLowerCase().includes(q))
            ) {
                continue;
            }
            result.push({
                ...o,
                itemClass: `sidebar-item ${o.name === this.selectedMetaObjectName ? 'selected' : ''}`
            });
            if (result.length >= 300) break;
        }
        this._filteredObjectsCache = {
            allObjectsList: this.allObjectsList,
            objectSearchTerm: this.objectSearchTerm,
            objCustomOnly: this.objCustomOnly,
            selectedMetaObjectName: this.selectedMetaObjectName,
            result
        };
        return result;
    }

    handleSelectMetadataObject(event) {
        const objName = event.currentTarget.dataset.name;
        if (!objName) return;
        this.selectedMetaObjectName = objName;
        this.describeSelectedMetadataObject(objName);
    }

    async describeSelectedMetadataObject(objName) {
        if (typeof this.getObjectDescribeFn !== 'function' || !objName) return;
        const seq = ++this._describeSeq;
        this.isDescribingObject = true;
        try {
            const desc = await this.getObjectDescribeFn(objName);
            if (seq !== this._describeSeq || !desc) return;

            const fields = (desc.fields || [])
                .map((f) => {
                    const attrs = [];
                    if (!f.nillable && f.createable) attrs.push('Required');
                    if (f.unique) attrs.push('Unique');
                    if (f.externalId) attrs.push('External ID');
                    if (f.updateable) attrs.push('Editable');
                    if (f.calculated) attrs.push('Formula/Rollup');

                    const activePicklists = (f.picklistValues || []).filter((p) => p.active !== false);
                    const picklistSummary =
                        activePicklists
                            .slice(0, 15)
                            .map((p) => p.value)
                            .join(' | ') + (activePicklists.length > 15 ? ' ...' : '');
                    const label = f.label || f.name;
                    const typeDisplay = formatFieldTypeBadge(f);
                    const calculatedFormula = f.calculatedFormula || '';

                    return {
                        name: f.name,
                        label,
                        type: f.type,
                        typeDisplay,
                        badgeClass: f.calculated ? 'type-badge formula' : f.custom ? 'type-badge custom' : 'type-badge',
                        attributesSummary: attrs.join(', ') || 'Read-Only',
                        calculatedFormula,
                        picklistCount: activePicklists.length,
                        picklistSummary,
                        referenceSummary: (f.referenceTo || []).join(', '),
                        inlineHelpText: f.inlineHelpText || '',
                        _searchText:
                            `${f.name}\n${label}\n${typeDisplay}\n${calculatedFormula}\n${picklistSummary}`.toLowerCase()
                    };
                })
                .sort((a, b) => a.name.localeCompare(b.name));

            const childRelationships = (desc.childRelationships || [])
                .filter((cr) => cr.relationshipName || cr.childSObject)
                .map((cr, idx) => ({
                    key: `${cr.childSObject}_${cr.field}_${idx}`,
                    relationshipName: cr.relationshipName || '(none)',
                    childSObject: cr.childSObject,
                    field: cr.field,
                    cascadeDelete: cr.cascadeDelete ? 'Yes' : 'No'
                }));

            const recordTypes = (desc.recordTypeInfos || []).map((rt) => ({
                name: rt.name,
                developerName: rt.developerName || rt.name,
                recordTypeId: rt.recordTypeId,
                active: rt.active ? 'Yes' : 'No',
                defaultRecordTypeMapping: rt.defaultRecordTypeMapping ? 'Yes' : 'No'
            }));

            this.objectMetadata = {
                name: desc.name,
                label: desc.label,
                keyPrefix: desc.keyPrefix || '',
                fields,
                childRelationships,
                recordTypes
            };
        } catch (err) {
            if (seq === this._describeSeq) {
                this.showToast('Metadata Describe Error', err.message || String(err), 'error');
            }
        } finally {
            if (seq === this._describeSeq) {
                this.isDescribingObject = false;
            }
        }
    }

    get hasObjectMetadata() {
        return Boolean(this.objectMetadata);
    }
    get isMetaSubFields() {
        return this.metaSubTab === 'fields';
    }
    get isMetaSubChildren() {
        return this.metaSubTab === 'children';
    }
    get isMetaSubRecordTypes() {
        return this.metaSubTab === 'recordTypes';
    }

    get metaSubFieldsClass() {
        return `filter-chip ${this.isMetaSubFields ? 'active' : ''}`;
    }
    get metaSubChildrenClass() {
        return `filter-chip ${this.isMetaSubChildren ? 'active' : ''}`;
    }
    get metaSubRecordTypesClass() {
        return `filter-chip ${this.isMetaSubRecordTypes ? 'active' : ''}`;
    }

    handleMetaSubTabChange(event) {
        this.metaSubTab = event.currentTarget.dataset.sub;
    }
    handleMetaFieldFilterChange(event) {
        this.metaFieldFilter = event.target.value;
    }

    get filteredMetaFields() {
        if (!this.objectMetadata || !this.objectMetadata.fields) return [];
        const cache = this._filteredMetaFieldsCache;
        if (cache && cache.objectMetadata === this.objectMetadata && cache.metaFieldFilter === this.metaFieldFilter) {
            return cache.result;
        }
        const q = (this.metaFieldFilter || '').trim().toLowerCase();
        const result = !q
            ? this.objectMetadata.fields
            : this.objectMetadata.fields.filter((f) =>
                  f._searchText
                      ? f._searchText.includes(q)
                      : f.name.toLowerCase().includes(q) ||
                        f.label.toLowerCase().includes(q) ||
                        f.typeDisplay.toLowerCase().includes(q) ||
                        (f.calculatedFormula && f.calculatedFormula.toLowerCase().includes(q)) ||
                        (f.picklistSummary && f.picklistSummary.toLowerCase().includes(q))
              );
        this._filteredMetaFieldsCache = {
            objectMetadata: this.objectMetadata,
            metaFieldFilter: this.metaFieldFilter,
            result
        };
        return result;
    }

    handleGenerateSoqlFromMetadata() {
        if (!this.objectMetadata) return;
        const fields = this.objectMetadata.fields
            .filter((f) => f.type !== 'address' && f.type !== 'location' && f.type !== 'base64')
            .slice(0, 100)
            .map((f) => f.name);
        const q = `SELECT ${fields.join(', ')} FROM ${this.objectMetadata.name} LIMIT 50`;
        this.dispatchEvent(new CustomEvent('openquery', { detail: { query: q } }));
    }

    handleExportMetadataCsv() {
        if (!this.objectMetadata) return;
        const headers = [
            'Field Label',
            'API Name',
            'Type',
            'Attributes',
            'Formula',
            'Picklist Values',
            'References',
            'Help Text'
        ];
        const rows = this.objectMetadata.fields.map((f) => [
            f.label,
            f.name,
            f.typeDisplay,
            f.attributesSummary,
            f.calculatedFormula,
            f.picklistSummary,
            f.referenceSummary,
            f.inlineHelpText
        ]);
        const csv = buildCsvString(headers, rows);
        const result = downloadTextFile(`${this.objectMetadata.name}_DataDictionary.csv`, csv);
        if (result.ok) {
            this.showToast('Download Started', `Downloading ${this.objectMetadata.name}_DataDictionary.csv`, 'success');
        } else {
            this.showToast('Download Failed', result.error || 'Browser blocked file download.', 'error');
        }
    }

    handleOpenImportFromMetadata() {
        if (!this.objectMetadata?.name) return;
        this.dispatchEvent(new CustomEvent('openimport', { detail: { objectName: this.objectMetadata.name } }));
    }

    get isPlatformEventObject() {
        return Boolean(this.objectMetadata?.name && this.objectMetadata.name.endsWith('__e'));
    }

    get isChangeEventObject() {
        return Boolean(this.objectMetadata?.name && this.objectMetadata.name.endsWith('ChangeEvent'));
    }

    get canStreamInEventsTab() {
        return this.isPlatformEventObject || this.isChangeEventObject;
    }

    get openEventsButtonLabel() {
        return this.isPlatformEventObject ? 'Stream / Publish Event' : 'Stream CDC Events';
    }

    handleOpenEventsFromMetadata() {
        const name = this.objectMetadata?.name;
        if (!name) return;
        if (this.isPlatformEventObject) {
            this.dispatchEvent(
                new CustomEvent('openevents', {
                    detail: {
                        channel: `/event/${name}`,
                        channelType: 'platform_event',
                        openPublisher: true,
                        eventApiName: name
                    }
                })
            );
        } else if (this.isChangeEventObject) {
            this.dispatchEvent(
                new CustomEvent('openevents', {
                    detail: {
                        channel: `/data/${name}`,
                        channelType: 'cdc',
                        openPublisher: false
                    }
                })
            );
        }
    }

    showToast(title, message, variant = 'info') {
        this.dispatchEvent(new ShowToastEvent({ title, message, variant }));
    }
}
