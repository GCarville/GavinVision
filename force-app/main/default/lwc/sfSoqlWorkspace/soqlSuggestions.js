import { formatSoqlStringLiteral } from './soqlSyntax';

// Standard SOQL Date Literals for Date / DateTime WHERE clause autocomplete
const SOQL_DATE_LITERALS = [
    { token: 'TODAY', badge: 'Date Literal', desc: 'Current day' },
    { token: 'YESTERDAY', badge: 'Date Literal', desc: 'Previous day' },
    { token: 'TOMORROW', badge: 'Date Literal', desc: 'Next day' },
    { token: 'THIS_WEEK', badge: 'Date Literal', desc: 'Current calendar week' },
    { token: 'LAST_WEEK', badge: 'Date Literal', desc: 'Previous calendar week' },
    { token: 'NEXT_WEEK', badge: 'Date Literal', desc: 'Next calendar week' },
    { token: 'LAST_N_DAYS:7', badge: 'Date Literal', desc: 'Last 7 days' },
    { token: 'LAST_N_DAYS:30', badge: 'Date Literal', desc: 'Last 30 days' },
    { token: 'LAST_N_DAYS:90', badge: 'Date Literal', desc: 'Last 90 days' },
    { token: 'NEXT_N_DAYS:30', badge: 'Date Literal', desc: 'Next 30 days' },
    { token: 'THIS_MONTH', badge: 'Date Literal', desc: 'Current calendar month' },
    { token: 'LAST_MONTH', badge: 'Date Literal', desc: 'Previous calendar month' },
    { token: 'THIS_QUARTER', badge: 'Date Literal', desc: 'Current quarter' },
    { token: 'LAST_QUARTER', badge: 'Date Literal', desc: 'Previous quarter' },
    { token: 'THIS_YEAR', badge: 'Date Literal', desc: 'Current calendar year' },
    { token: 'LAST_YEAR', badge: 'Date Literal', desc: 'Previous calendar year' }
];

export function makeSuggestion({
    key,
    displayText,
    insertValue,
    badge,
    tooltip,
    kind = 'field',
    replaceStart,
    replaceEnd,
    cursorOffset = null,
    isSelectField = false,
    listNeedsComma = false
}) {
    return {
        key,
        displayText,
        insertValue,
        badge,
        tooltip,
        kind,
        pillClass: `suggestion-pill kind-${kind}`,
        replaceStart,
        replaceEnd,
        cursorOffset,
        isSelectField,
        listNeedsComma
    };
}

export function buildWhereValueSuggestions(
    resolved,
    fieldPath,
    operator,
    partialSearch,
    replaceStart,
    replaceEnd,
    listNeedsComma,
    currentUser
) {
    const q = (partialSearch || '').trim().toLowerCase();
    const suggestions = [];
    const { field, parentDescribe, isRecordTypeDevName, isRecordTypeName } = resolved;
    const fType = (field.type || '').toLowerCase();
    const opUpper = (operator || '').toUpperCase();

    // 1. RecordTypeId / RecordType.DeveloperName / RecordType.Name
    if ((field.name && field.name.toLowerCase() === 'recordtypeid') || isRecordTypeDevName || isRecordTypeName) {
        const rts = (parentDescribe && parentDescribe.recordTypeInfos) || [];
        rts.forEach((rt) => {
            if (rt.master && (isRecordTypeDevName || isRecordTypeName)) return;
            const val = isRecordTypeDevName
                ? rt.developerName || rt.name
                : isRecordTypeName
                  ? rt.name
                  : rt.recordTypeId;
            if (!val) return;
            const hay = `${val} ${rt.name || ''} ${rt.developerName || ''}`.toLowerCase();
            if (q && !hay.includes(q)) return;
            const literal = formatSoqlStringLiteral(val);
            const badgeParts = [rt.name];
            if (rt.defaultRecordTypeMapping) badgeParts.push('Default');
            if (rt.active === false) badgeParts.push('Inactive');
            suggestions.push(
                makeSuggestion({
                    key: 'rtval_' + val,
                    displayText: literal,
                    insertValue: literal,
                    badge: badgeParts.filter(Boolean).join(' • '),
                    tooltip: `RecordType: ${rt.name} (${rt.developerName || rt.recordTypeId})`,
                    kind: 'value',
                    replaceStart,
                    replaceEnd,
                    listNeedsComma
                })
            );
        });
        return {
            title: `RecordType Values for ${fieldPath} (${suggestions.length})`,
            suggestions: suggestions.slice(0, 50)
        };
    }

    // 2. Picklist / Multi-Picklist / Combobox
    if (fType === 'picklist' || fType === 'multipicklist' || fType === 'combobox') {
        const allVals = field.picklistValues || [];
        const activeVals = allVals.filter((p) => p.active !== false);
        const inactiveVals = allVals.filter((p) => p.active === false);
        const ordered = [...activeVals, ...inactiveVals];

        ordered.forEach((pv) => {
            const hay = `${pv.value || ''} ${pv.label || ''}`.toLowerCase();
            if (q && !hay.includes(q)) return;
            const literal = formatSoqlStringLiteral(pv.value);
            const badgeParts = [];
            if (pv.label && pv.label !== pv.value) badgeParts.push(pv.label);
            if (pv.defaultValue) badgeParts.push('Default');
            if (pv.active === false) badgeParts.push('Inactive');
            suggestions.push(
                makeSuggestion({
                    key: 'pv_' + pv.value,
                    displayText: literal,
                    insertValue: literal,
                    badge: badgeParts.length ? badgeParts.join(' • ') : 'Picklist',
                    tooltip: `API Value: ${pv.value} | Label: ${pv.label || pv.value}`,
                    kind: 'value',
                    replaceStart,
                    replaceEnd,
                    listNeedsComma
                })
            );
        });

        if (
            field.nillable !== false &&
            !listNeedsComma &&
            (!q || 'null'.includes(q)) &&
            !opUpper.includes('IN') &&
            !opUpper.includes('CLUDES')
        ) {
            suggestions.push(
                makeSuggestion({
                    key: 'pv_null',
                    displayText: 'null',
                    insertValue: 'null',
                    badge: 'Null',
                    tooltip: 'Match blank / null value',
                    kind: 'operator',
                    replaceStart,
                    replaceEnd
                })
            );
        }

        return {
            title: `Picklist Values for ${fieldPath} (${suggestions.length} available)`,
            suggestions: suggestions.slice(0, 60)
        };
    }

    // 3. Boolean
    if (fType === 'boolean') {
        ['true', 'false'].forEach((bVal) => {
            if (q && !bVal.includes(q)) return;
            suggestions.push(
                makeSuggestion({
                    key: 'bool_' + bVal,
                    displayText: bVal,
                    insertValue: bVal,
                    badge: 'Boolean',
                    tooltip: `Boolean ${bVal}`,
                    kind: 'value',
                    replaceStart,
                    replaceEnd,
                    listNeedsComma
                })
            );
        });
        return {
            title: `Boolean Values for ${fieldPath}`,
            suggestions
        };
    }

    // 4. Date / DateTime
    if (fType === 'date' || fType === 'datetime') {
        const todayIso = new Date().toISOString().slice(0, 10);
        const sampleLiteral = fType === 'datetime' ? `${todayIso}T00:00:00Z` : todayIso;
        if (!q || sampleLiteral.toLowerCase().includes(q)) {
            suggestions.push(
                makeSuggestion({
                    key: 'dt_sample',
                    displayText: sampleLiteral,
                    insertValue: sampleLiteral,
                    badge: fType === 'datetime' ? 'ISO DateTime' : 'ISO Date',
                    tooltip: `Today as ${fType}`,
                    kind: 'value',
                    replaceStart,
                    replaceEnd,
                    listNeedsComma
                })
            );
        }
        SOQL_DATE_LITERALS.forEach((lit) => {
            if (q && !lit.token.toLowerCase().includes(q) && !lit.desc.toLowerCase().includes(q)) return;
            suggestions.push(
                makeSuggestion({
                    key: 'dt_' + lit.token,
                    displayText: lit.token,
                    insertValue: lit.token,
                    badge: lit.desc,
                    tooltip: `SOQL Date Literal: ${lit.token} (${lit.desc})`,
                    kind: 'value',
                    replaceStart,
                    replaceEnd,
                    listNeedsComma
                })
            );
        });
        if (field.nillable !== false && (!q || 'null'.includes(q))) {
            suggestions.push(
                makeSuggestion({
                    key: 'dt_null',
                    displayText: 'null',
                    insertValue: 'null',
                    badge: 'Null',
                    tooltip: 'Match blank date',
                    kind: 'operator',
                    replaceStart,
                    replaceEnd
                })
            );
        }
        return {
            title: `Date Literals for ${fieldPath} (${fType})`,
            suggestions
        };
    }

    // 5. User Reference Lookups (OwnerId, CreatedById, LastModifiedById, or any reference to User)
    const refs = field.referenceTo || [];
    if (fType === 'reference' && refs.includes('User') && currentUser.id) {
        const myId = currentUser.id;
        const myLiteral = formatSoqlStringLiteral(myId);
        if (!q || myId.toLowerCase().includes(q) || 'me'.includes(q) || 'current'.includes(q)) {
            suggestions.push(
                makeSuggestion({
                    key: 'ref_me',
                    displayText: myLiteral,
                    insertValue: myLiteral,
                    badge: `My User (${currentUser.username || 'Current User'})`,
                    tooltip: 'Insert current logged-in User ID',
                    kind: 'value',
                    replaceStart,
                    replaceEnd,
                    listNeedsComma
                })
            );
        }
    }

    // 6. LIKE patterns for text fields
    if (opUpper === 'LIKE') {
        const patterns = [
            { val: "'%%'", badge: 'Contains', offset: 2 },
            { val: "'%'", badge: 'Starts/Ends With', offset: 1 }
        ];
        patterns.forEach((p, idx) => {
            suggestions.push(
                makeSuggestion({
                    key: 'like_' + idx,
                    displayText: p.val,
                    insertValue: p.val,
                    badge: p.badge,
                    tooltip: `LIKE pattern ${p.val}`,
                    kind: 'value',
                    replaceStart,
                    replaceEnd,
                    cursorOffset: p.offset
                })
            );
        });
        return {
            title: `LIKE Patterns for ${fieldPath}`,
            suggestions
        };
    }

    // 7. Generic fallback values (null, '', or numeric sample)
    if (field.nillable !== false && (!q || 'null'.includes(q))) {
        suggestions.push(
            makeSuggestion({
                key: 'gen_null',
                displayText: 'null',
                insertValue: 'null',
                badge: 'Null',
                tooltip: 'Match null value',
                kind: 'operator',
                replaceStart,
                replaceEnd,
                listNeedsComma
            })
        );
    }
    if (['string', 'textarea', 'email', 'phone', 'url', 'id', 'reference'].includes(fType) && !q) {
        suggestions.push(
            makeSuggestion({
                key: 'gen_quotes',
                displayText: "''",
                insertValue: "''",
                badge: fType,
                tooltip: 'Insert quoted string literal',
                kind: 'value',
                replaceStart,
                replaceEnd,
                cursorOffset: 1,
                listNeedsComma
            })
        );
    }
    if (['int', 'double', 'currency', 'percent'].includes(fType) && !q) {
        ['0', '100'].forEach((num) => {
            suggestions.push(
                makeSuggestion({
                    key: 'num_' + num,
                    displayText: num,
                    insertValue: num,
                    badge: fType,
                    tooltip: `Numeric value ${num}`,
                    kind: 'value',
                    replaceStart,
                    replaceEnd,
                    listNeedsComma
                })
            );
        });
    }

    return {
        title: `Values for ${fieldPath} (${fType})`,
        suggestions
    };
}

export function buildWhereOperatorSuggestions(field, fieldPath, cursorPos, cursorEnd) {
    const fType = (field && field.type ? field.type : 'string').toLowerCase();
    const ops = [];
    if (fType === 'boolean') {
        ops.push(
            { display: '= true', insert: '= true', badge: 'Boolean' },
            { display: '= false', insert: '= false', badge: 'Boolean' },
            { display: '!= true', insert: '!= true', badge: 'Boolean' }
        );
    } else if (fType === 'multipicklist') {
        ops.push(
            { display: 'INCLUDES ()', insert: 'INCLUDES ()', badge: 'Multi-Picklist', offset: 10 },
            { display: 'EXCLUDES ()', insert: 'EXCLUDES ()', badge: 'Multi-Picklist', offset: 10 },
            { display: '= ', insert: '= ', badge: 'Equals' },
            { display: '!= ', insert: '!= ', badge: 'Not Equals' },
            { display: '= null', insert: '= null', badge: 'Is Blank' },
            { display: '!= null', insert: '!= null', badge: 'Is Not Blank' }
        );
    } else if (fType === 'picklist' || fType === 'combobox') {
        ops.push(
            { display: '= ', insert: '= ', badge: 'Equals' },
            { display: '!= ', insert: '!= ', badge: 'Not Equals' },
            { display: 'IN ()', insert: 'IN ()', badge: 'In List', offset: 4 },
            { display: 'NOT IN ()', insert: 'NOT IN ()', badge: 'Not In List', offset: 8 },
            { display: '= null', insert: '= null', badge: 'Is Blank' },
            { display: '!= null', insert: '!= null', badge: 'Is Not Blank' }
        );
    } else if (['date', 'datetime', 'int', 'double', 'currency', 'percent'].includes(fType)) {
        ops.push(
            { display: '= ', insert: '= ', badge: 'Equals' },
            { display: '!= ', insert: '!= ', badge: 'Not Equals' },
            { display: '>= ', insert: '>= ', badge: 'Greater/Equal' },
            { display: '<= ', insert: '<= ', badge: 'Less/Equal' },
            { display: '> ', insert: '> ', badge: 'Greater Than' },
            { display: '< ', insert: '< ', badge: 'Less Than' },
            { display: '= null', insert: '= null', badge: 'Is Blank' },
            { display: '!= null', insert: '!= null', badge: 'Is Not Blank' }
        );
    } else {
        ops.push(
            { display: '= ', insert: '= ', badge: 'Equals' },
            { display: '!= ', insert: '!= ', badge: 'Not Equals' },
            { display: "LIKE '%%'", insert: "LIKE '%%'", badge: 'Contains', offset: 7 },
            { display: 'IN ()', insert: 'IN ()', badge: 'In List', offset: 4 },
            { display: 'NOT IN ()', insert: 'NOT IN ()', badge: 'Not In List', offset: 8 },
            { display: '= null', insert: '= null', badge: 'Is Blank' },
            { display: '!= null', insert: '!= null', badge: 'Is Not Blank' }
        );
    }

    return {
        title: `Operators for ${fieldPath} (${fType})`,
        suggestions: ops.map((o, idx) =>
            makeSuggestion({
                key: 'op_' + idx + '_' + o.display,
                displayText: o.display,
                insertValue: o.insert,
                badge: o.badge,
                tooltip: `Insert ${o.display}`,
                kind: 'operator',
                replaceStart: cursorPos,
                replaceEnd: cursorEnd,
                cursorOffset: o.offset !== undefined ? o.offset : null
            })
        )
    };
}
