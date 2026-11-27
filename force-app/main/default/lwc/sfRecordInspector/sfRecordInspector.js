import { LightningElement, api, track, wire } from 'lwc';
import { NavigationMixin } from 'lightning/navigation';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { getRecord, updateRecord } from 'lightning/uiRecordApi';
import {
    buildCsvString,
    coerceValueForFieldType,
    copyTextToClipboard,
    downloadTextFile,
    formatFieldTypeBadge,
    isSameRecord,
    isValidSalesforceId,
    to18CharId
} from 'c/orgCockpitService';

function escapeSoqlLike(value) {
    return String(value || '')
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/%/g, '\\%')
        .replace(/_/g, '\\_');
}

function escapeSoslTerm(value) {
    const trimmed = String(value || '')
        .trim()
        .replace(/^\*+|\*+$/g, '')
        .trim();
    if (!trimmed) return '';
    return trimmed.replace(/[?&|!{}[\]()^~*:\\"'+-]/g, '\\$&');
}

export default class SfRecordInspector extends NavigationMixin(LightningElement) {
    @api bridgeReady = false;
    @api readOnlyMode = false;
    @api isProduction = false;
    @api restRequestFn;
    @api getObjectDescribeFn;
    @api resolveObjectNameFn;
    @api confirmWriteFn;

    @track inspectRecordIdInput = '';
    @track inspectedRecordId = '';
    @track inspectedObjectName = '';
    @track inspectedObjectLabel = '';
    @track isInspectingRecord = false;
    @track recordInspectError = '';
    @track allRecordFields = [];
    @track recordFieldSearch = '';
    @track hideNullFields = false;
    @track customFieldsOnly = false;
    @track formulaFieldsOnly = false;
    @track editableFieldsOnly = false;
    @track inlineEditMode = false;
    @track dirtyFieldValues = {};
    @track isSavingRecordEdits = false;

    @track recordFinderObject = 'Account';
    @track recordFinderTerm = '';
    @track recordFinderResults = [];

    wiredUiRecordData = null;
    _recordInspectionSeq = 0;
    _filteredFieldsCache = null;

    @wire(getRecord, { recordId: '$inspectedRecordId', layoutTypes: ['Full'], modes: ['View'] })
    wiredInspectedRecordHandler({ data }) {
        if (data && isSameRecord(data.id, this.inspectedRecordId)) {
            this.wiredUiRecordData = data;
        }
    }

    @api
    setRecordIdInput(recordId) {
        const clean = recordId ? String(recordId).trim() : '';
        this.inspectRecordIdInput = isValidSalesforceId(clean) ? to18CharId(clean) : clean;
    }

    @api
    async inspect(recordId, preserveDrafts = false) {
        const clean = recordId ? String(recordId).trim() : '';
        if (!isValidSalesforceId(clean)) {
            this.recordInspectError = 'Please enter a valid 15 or 18-character Salesforce Record ID.';
            return;
        }
        const id18 = to18CharId(clean);
        this.inspectRecordIdInput = id18;
        await this.inspectRecord(id18, preserveDrafts);
    }

    @api
    getWorkspaceSnapshot() {
        return {
            recordId: this.inspectedRecordId || this.inspectRecordIdInput || '',
            recordFieldSearch: this.recordFieldSearch || '',
            hideNullFields: Boolean(this.hideNullFields),
            customFieldsOnly: Boolean(this.customFieldsOnly),
            formulaFieldsOnly: Boolean(this.formulaFieldsOnly),
            editableFieldsOnly: Boolean(this.editableFieldsOnly),
            recordFinderObject: this.recordFinderObject || 'Account',
            recordFinderTerm: this.recordFinderTerm || ''
        };
    }

    @api
    restoreWorkspaceSnapshot(snapshot) {
        if (!snapshot || typeof snapshot !== 'object') return;
        if (typeof snapshot.recordFieldSearch === 'string') {
            this.recordFieldSearch = snapshot.recordFieldSearch;
        }
        if (typeof snapshot.hideNullFields === 'boolean') {
            this.hideNullFields = snapshot.hideNullFields;
        }
        if (typeof snapshot.customFieldsOnly === 'boolean') {
            this.customFieldsOnly = snapshot.customFieldsOnly;
        }
        if (typeof snapshot.formulaFieldsOnly === 'boolean') {
            this.formulaFieldsOnly = snapshot.formulaFieldsOnly;
        }
        if (typeof snapshot.editableFieldsOnly === 'boolean') {
            this.editableFieldsOnly = snapshot.editableFieldsOnly;
        }
        if (typeof snapshot.recordFinderObject === 'string' && snapshot.recordFinderObject) {
            this.recordFinderObject = snapshot.recordFinderObject;
        }
        if (typeof snapshot.recordFinderTerm === 'string') {
            this.recordFinderTerm = snapshot.recordFinderTerm;
        }
        if (snapshot.recordId && isValidSalesforceId(snapshot.recordId)) {
            this.inspectRecordIdInput = to18CharId(snapshot.recordId);
        }
    }

    handleRecordIdInputChange(event) {
        this.inspectRecordIdInput = (event.target.value || '').trim();
    }

    handleInspectRecordClick() {
        const id = (this.inspectRecordIdInput || '').trim();
        if (!isValidSalesforceId(id)) {
            this.recordInspectError = 'Please enter a valid 15 or 18-character Salesforce Record ID.';
            return;
        }
        const id18 = to18CharId(id);
        this.inspectRecordIdInput = id18;
        this.dispatchEvent(new CustomEvent('recordselected', { detail: { recordId: id18 } }));
        this.inspectRecord(id18);
    }

    handleInspectRelatedId(event) {
        const targetId = event.currentTarget.dataset.id;
        if (!targetId || !isValidSalesforceId(targetId)) return;
        const id18 = to18CharId(targetId);
        this.inspectRecordIdInput = id18;
        this.dispatchEvent(new CustomEvent('recordselected', { detail: { recordId: id18 } }));
        this.inspectRecord(id18);
    }

    async inspectRecord(recordId, preserveDrafts = false) {
        if (
            typeof this.restRequestFn !== 'function' ||
            typeof this.getObjectDescribeFn !== 'function' ||
            typeof this.resolveObjectNameFn !== 'function'
        ) {
            return;
        }
        const inspectionSeq = ++this._recordInspectionSeq;
        if (!isSameRecord(recordId, this.inspectedRecordId)) {
            this.wiredUiRecordData = null;
        }
        this.isInspectingRecord = true;
        this.recordInspectError = '';
        if (!preserveDrafts) {
            this.allRecordFields = [];
            this.inspectedObjectName = '';
            this.inspectedObjectLabel = '';
            this.dirtyFieldValues = {};
        }
        this.inspectedRecordId = recordId;

        try {
            const objName = await this.resolveObjectNameFn(recordId);
            if (inspectionSeq !== this._recordInspectionSeq) return;
            if (!objName) {
                throw new Error(`Could not resolve SObject type for Key Prefix "${recordId.substring(0, 3)}".`);
            }

            const [describe, recordRes] = await Promise.all([
                this.getObjectDescribeFn(objName, { useToolingApi: false }),
                this.restRequestFn(`/sobjects/${encodeURIComponent(objName)}/${encodeURIComponent(recordId)}`)
            ]);
            if (inspectionSeq !== this._recordInspectionSeq) return;

            const recordData = (recordRes && recordRes.body) || {};
            const uiRecordFields =
                this.wiredUiRecordData && isSameRecord(this.wiredUiRecordData.id, recordId)
                    ? this.wiredUiRecordData.fields
                    : {};
            this.inspectedObjectName = objName;
            this.inspectedObjectLabel = (describe && describe.label) || objName;

            const fieldsMeta = (describe && describe.fields) || [];
            const fieldRows = fieldsMeta.map((f) => {
                const rawVal = recordData[f.name];
                const isNull = rawVal === null || rawVal === undefined || rawVal === '';
                let formattedVal = '';
                if (rawVal !== null && rawVal !== undefined) {
                    formattedVal = typeof rawVal === 'object' ? JSON.stringify(rawVal) : String(rawVal);
                }

                let relationshipDisplay = '';
                if (f.relationshipName && recordData[f.relationshipName] && recordData[f.relationshipName].Name) {
                    relationshipDisplay = recordData[f.relationshipName].Name;
                } else if (uiRecordFields && uiRecordFields[f.relationshipName]) {
                    relationshipDisplay = uiRecordFields[f.relationshipName].displayValue || '';
                }

                const isRef = (f.type === 'reference' || f.type === 'id') && isValidSalesforceId(formattedVal);
                const picklistVals = (f.picklistValues || []).filter((p) => p.active !== false);

                let badgeClass = 'type-badge';
                if (f.calculated) {
                    badgeClass = 'type-badge formula';
                } else if (f.custom) {
                    badgeClass = 'type-badge custom';
                }

                const apiName = f.name;
                const label = f.label || f.name;
                const typeLabel = formatFieldTypeBadge(f);
                return {
                    apiName,
                    label,
                    type: f.type || 'string',
                    typeLabel,
                    badgeClass,
                    rawValue: rawVal,
                    formattedValue: formattedVal,
                    isNull,
                    isCustom: f.custom === true,
                    isCalculated: f.calculated === true,
                    formula: f.calculatedFormula || '',
                    isUpdateable: f.updateable === true,
                    isBoolean: f.type === 'boolean',
                    hasPicklist: f.type === 'picklist' && picklistVals.length > 0,
                    picklistValues: picklistVals,
                    isReferenceValue: isRef,
                    relationshipDisplay,
                    helpText: f.inlineHelpText || '',
                    _searchText: `${apiName}\n${label}\n${formattedVal}\n${typeLabel}`.toLowerCase()
                };
            });

            fieldRows.sort((a, b) => {
                if (a.apiName === 'Id') return -1;
                if (b.apiName === 'Id') return 1;
                if (a.apiName === 'Name') return -1;
                if (b.apiName === 'Name') return 1;
                return a.apiName.localeCompare(b.apiName);
            });

            this.allRecordFields = fieldRows;
        } catch (err) {
            if (inspectionSeq === this._recordInspectionSeq) {
                this.recordInspectError = err.message || String(err);
            }
        } finally {
            if (inspectionSeq === this._recordInspectionSeq) {
                this.isInspectingRecord = false;
            }
        }
    }

    get hasInspectedRecord() {
        return !this.isInspectingRecord && this.allRecordFields.length > 0;
    }

    get showRecordEmptyState() {
        return !this.isInspectingRecord && !this.hasInspectedRecord && !this.recordInspectError;
    }

    get filteredRecordFields() {
        const cache = this._filteredFieldsCache;
        if (
            cache &&
            cache.allRecordFields === this.allRecordFields &&
            cache.recordFieldSearch === this.recordFieldSearch &&
            cache.hideNullFields === this.hideNullFields &&
            cache.customFieldsOnly === this.customFieldsOnly &&
            cache.formulaFieldsOnly === this.formulaFieldsOnly &&
            cache.editableFieldsOnly === this.editableFieldsOnly &&
            cache.inlineEditMode === this.inlineEditMode &&
            cache.readOnlyMode === this.readOnlyMode &&
            cache.dirtyFieldValues === this.dirtyFieldValues
        ) {
            return cache.result;
        }

        const q = (this.recordFieldSearch || '').trim().toLowerCase();
        const canEdit = !this.readOnlyMode && this.inlineEditMode;
        const result = this.allRecordFields
            .filter((f) => {
                if (this.hideNullFields && f.isNull) return false;
                if (this.customFieldsOnly && !f.isCustom) return false;
                if (this.formulaFieldsOnly && !f.isCalculated) return false;
                if (this.editableFieldsOnly && !f.isUpdateable) return false;
                if (!q) return true;
                return f._searchText
                    ? f._searchText.includes(q)
                    : f.apiName.toLowerCase().includes(q) ||
                          f.label.toLowerCase().includes(q) ||
                          f.formattedValue.toLowerCase().includes(q) ||
                          f.typeLabel.toLowerCase().includes(q);
            })
            .map((f) => {
                const isDirty = Object.prototype.hasOwnProperty.call(this.dirtyFieldValues, f.apiName);
                const draftVal = isDirty ? this.dirtyFieldValues[f.apiName] : f.rawValue;
                const draftStr = draftVal === null || draftVal === undefined ? '' : String(draftVal);
                const showInlineInput = canEdit && f.isUpdateable;
                return {
                    ...f,
                    isDirty,
                    rowClass: isDirty ? 'row-dirty' : '',
                    showInlineInput,
                    draftValue: draftStr,
                    draftBoolValue: Boolean(draftVal),
                    picklistOptions:
                        showInlineInput && f.hasPicklist
                            ? (f.picklistValues || []).map((p) => ({
                                  label: p.label,
                                  value: p.value,
                                  selected: p.value === draftStr
                              }))
                            : []
                };
            });

        this._filteredFieldsCache = {
            allRecordFields: this.allRecordFields,
            recordFieldSearch: this.recordFieldSearch,
            hideNullFields: this.hideNullFields,
            customFieldsOnly: this.customFieldsOnly,
            formulaFieldsOnly: this.formulaFieldsOnly,
            editableFieldsOnly: this.editableFieldsOnly,
            inlineEditMode: this.inlineEditMode,
            readOnlyMode: this.readOnlyMode,
            dirtyFieldValues: this.dirtyFieldValues,
            result
        };
        return result;
    }

    get chipHideNullsClass() {
        return `filter-chip ${this.hideNullFields ? 'active' : ''}`;
    }

    get chipCustomOnlyClass() {
        return `filter-chip ${this.customFieldsOnly ? 'active' : ''}`;
    }

    get chipFormulaOnlyClass() {
        return `filter-chip ${this.formulaFieldsOnly ? 'active' : ''}`;
    }

    get chipEditableOnlyClass() {
        return `filter-chip ${this.editableFieldsOnly ? 'active' : ''}`;
    }

    get chipInlineEditModeClass() {
        return `filter-chip ${!this.readOnlyMode && this.inlineEditMode ? 'active' : ''}`;
    }

    get inlineEditModeLabel() {
        if (this.readOnlyMode) return 'Inline Edit: Locked (Safe Mode)';
        return this.inlineEditMode ? 'Inline Edit: ON' : 'Inline Edit: OFF';
    }

    handleRecordFieldSearchChange(event) {
        this.recordFieldSearch = event.target.value;
    }

    handleToggleHideNulls() {
        this.hideNullFields = !this.hideNullFields;
    }

    handleToggleCustomOnly() {
        this.customFieldsOnly = !this.customFieldsOnly;
    }

    handleToggleFormulaOnly() {
        this.formulaFieldsOnly = !this.formulaFieldsOnly;
    }

    handleToggleEditableOnly() {
        this.editableFieldsOnly = !this.editableFieldsOnly;
    }

    handleToggleInlineEditMode() {
        if (this.readOnlyMode) {
            this.showToast('Safe Mode Active', 'Unlock Read-Only Safe Mode in the header to edit records.', 'warning');
            return;
        }
        this.inlineEditMode = !this.inlineEditMode;
    }

    handleFieldDraftInputChange(event) {
        const fieldName = event.target.dataset.field;
        this.dirtyFieldValues = { ...this.dirtyFieldValues, [fieldName]: event.target.value };
    }

    handleFieldDraftCheckboxChange(event) {
        const fieldName = event.target.dataset.field;
        this.dirtyFieldValues = { ...this.dirtyFieldValues, [fieldName]: event.target.checked };
    }

    get dirtyFieldCount() {
        return Object.keys(this.dirtyFieldValues).length;
    }

    get hasDirtyRecordEdits() {
        return this.dirtyFieldCount > 0;
    }

    get isSaveRecordDisabled() {
        return this.isSavingRecordEdits || this.readOnlyMode;
    }

    get showSafeModeEditWarning() {
        return this.readOnlyMode && (this.inlineEditMode || this.hasDirtyRecordEdits);
    }

    handleDiscardInlineEdits() {
        this.dirtyFieldValues = {};
    }

    async handleSaveInlineEdits() {
        if (this.readOnlyMode) {
            this.showToast('Safe Mode Active', 'Unlock Read-Only Safe Mode in the header to save changes.', 'warning');
            return;
        }
        const { inspectedRecordId, inspectedObjectName, dirtyFieldValues } = this;
        if (
            !this.hasDirtyRecordEdits ||
            !inspectedRecordId ||
            !inspectedObjectName ||
            this.isInspectingRecord ||
            this.isSavingRecordEdits ||
            !this.allRecordFields.length
        ) {
            return;
        }

        if (typeof this.confirmWriteFn === 'function') {
            const allowed = await this.confirmWriteFn({
                operationType: 'record_save',
                objectName: inspectedObjectName,
                recordCount: this.dirtyFieldCount
            });
            if (!allowed) return;
        }

        const inspectionSeq = this._recordInspectionSeq;
        this.isSavingRecordEdits = true;
        this.recordInspectError = '';

        try {
            const payload = {};
            const fieldMap = new Map(this.allRecordFields.map((f) => [f.apiName, f]));

            Object.entries(dirtyFieldValues).forEach(([apiName, rawDraft]) => {
                const meta = fieldMap.get(apiName);
                payload[apiName] = coerceValueForFieldType(rawDraft, meta ? meta.type : 'string');
            });

            try {
                await this.restRequestFn(
                    `/sobjects/${encodeURIComponent(inspectedObjectName)}/${encodeURIComponent(inspectedRecordId)}`,
                    'PATCH',
                    payload
                );
            } catch {
                await updateRecord({
                    fields: {
                        ...payload,
                        Id: inspectedRecordId
                    }
                });
            }

            this.showToast(
                'Record Updated',
                `Saved ${Object.keys(payload).length} field(s) on ${inspectedObjectName}.`,
                'success'
            );
            if (inspectionSeq === this._recordInspectionSeq) {
                this.dirtyFieldValues = Object.fromEntries(
                    Object.entries(this.dirtyFieldValues).filter(([field, value]) => value !== dirtyFieldValues[field])
                );
                await this.inspectRecord(inspectedRecordId, true);
            }
        } catch (err) {
            const message = 'Failed to save changes: ' + (err.message || String(err));
            if (inspectionSeq === this._recordInspectionSeq) this.recordInspectError = message;
            this.showToast('Update Failed', message, 'error');
        } finally {
            this.isSavingRecordEdits = false;
        }
    }

    handleOpenStandardRecord() {
        if (!this.inspectedRecordId) return;
        this[NavigationMixin.Navigate]({
            type: 'standard__recordPage',
            attributes: {
                recordId: this.inspectedRecordId,
                actionName: 'view'
            }
        });
    }

    handleRecordFinderObjectChange(event) {
        this.recordFinderObject = (event.target.value || '').trim();
    }

    handleRecordFinderTermChange(event) {
        this.recordFinderTerm = (event.target.value || '').trim();
    }

    get hasRecordFinderResults() {
        return this.recordFinderResults.length > 0;
    }

    async handleFindRecords() {
        if (typeof this.restRequestFn !== 'function') return;
        const obj = (this.recordFinderObject || 'Account').trim();
        const rawTerm = (this.recordFinderTerm || '').trim();
        if (!obj) return;
        this.recordInspectError = '';
        try {
            if (rawTerm.replace(/[^a-zA-Z0-9]/g, '').length >= 2) {
                try {
                    const soslTerm = escapeSoslTerm(rawTerm);
                    const sosl = `FIND {${soslTerm}*} IN NAME FIELDS RETURNING ${obj}(Id, Name ORDER BY LastModifiedDate DESC LIMIT 15)`;
                    const soslRes = await this.restRequestFn(`/search/?q=${encodeURIComponent(sosl)}`);
                    const soslBody = soslRes && soslRes.body;
                    const soslRecords =
                        (soslBody && Array.isArray(soslBody.searchRecords) && soslBody.searchRecords) ||
                        (soslBody && Array.isArray(soslBody.records) && soslBody.records) ||
                        (Array.isArray(soslBody) ? soslBody : []);
                    if (soslRecords.length > 0) {
                        this.recordFinderResults = soslRecords.map((r) => ({
                            Id: r.Id,
                            displayLabel: r.Name || r.Id
                        }));
                        return;
                    }
                } catch {
                    // Fall back to SOQL LIKE query when object does not support SOSL
                }
            }

            const term = escapeSoqlLike(rawTerm);
            const whereClause = term ? `WHERE Name LIKE '%${term}%'` : '';
            const soql = `SELECT Id, Name FROM ${obj} ${whereClause} ORDER BY LastModifiedDate DESC LIMIT 15`;
            const res = await this.restRequestFn(`/query/?q=${encodeURIComponent(soql)}`);
            const records = (res && res.body && res.body.records) || [];
            this.recordFinderResults = records.map((r) => ({
                Id: r.Id,
                displayLabel: r.Name || r.Id
            }));
            if (!records.length) {
                this.showToast('No Matches', `No ${obj} records found matching "${this.recordFinderTerm}".`, 'info');
            }
        } catch {
            try {
                const fallbackSoql = `SELECT Id FROM ${obj} ORDER BY CreatedDate DESC LIMIT 15`;
                const res2 = await this.restRequestFn(`/query/?q=${encodeURIComponent(fallbackSoql)}`);
                const recs2 = (res2 && res2.body && res2.body.records) || [];
                this.recordFinderResults = recs2.map((r) => ({ Id: r.Id, displayLabel: r.Id }));
            } catch (e2) {
                this.recordInspectError = e2.message || String(e2);
            }
        }
    }

    handleSelectFoundRecord(event) {
        const recId = event.currentTarget.dataset.id;
        if (!recId) return;
        const id18 = isValidSalesforceId(recId) ? to18CharId(recId) : recId;
        this.inspectRecordIdInput = id18;
        this.recordFinderResults = [];
        this.dispatchEvent(new CustomEvent('recordselected', { detail: { recordId: id18 } }));
        this.inspectRecord(id18);
    }

    handleJumpToSoqlForInspected() {
        if (!this.inspectedObjectName) return;
        const q = `SELECT Id, CreatedDate, LastModifiedDate FROM ${this.inspectedObjectName} WHERE Id = '${this.inspectedRecordId}'`;
        this.dispatchEvent(new CustomEvent('openquery', { detail: { query: q } }));
    }

    handleExportRecordJson() {
        const exportObj = {
            objectApiName: this.inspectedObjectName,
            recordId: this.inspectedRecordId,
            fields: {}
        };
        this.allRecordFields.forEach((f) => {
            exportObj.fields[f.apiName] = f.rawValue;
        });
        this.triggerDownload(
            `${this.inspectedObjectName}_${this.inspectedRecordId}.json`,
            JSON.stringify(exportObj, null, 2)
        );
    }

    handleExportRecordCsv() {
        const headers = ['Field Label', 'API Name', 'Data Type', 'Value', 'Is Custom', 'Is Updateable', 'Formula'];
        const rows = this.filteredRecordFields.map((f) => [
            f.label,
            f.apiName,
            f.typeLabel,
            f.formattedValue,
            f.isCustom,
            f.isUpdateable,
            f.formula
        ]);
        const csv = buildCsvString(headers, rows);
        this.triggerDownload(`${this.inspectedObjectName}_${this.inspectedRecordId}_fields.csv`, csv);
    }

    handleCopyText(event) {
        const val = event.currentTarget.dataset.copy;
        copyTextToClipboard(val || '').then(() => {
            this.showToast('Copied', 'Copied to clipboard!', 'success');
        });
    }

    triggerDownload(fileName, content) {
        const result = downloadTextFile(fileName, content);
        if (result.ok) {
            this.showToast('Download Started', `Downloading ${fileName}`, 'success');
        } else {
            this.showToast(
                'Download Failed',
                result.error || 'Browser blocked file download. Use Copy instead.',
                'error'
            );
        }
    }

    showToast(title, message, variant = 'info') {
        this.dispatchEvent(new ShowToastEvent({ title, message, variant }));
    }
}
