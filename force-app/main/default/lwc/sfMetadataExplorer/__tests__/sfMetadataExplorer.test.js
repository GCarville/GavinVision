import { createElement } from 'lwc';
import SfMetadataExplorer from 'c/sfMetadataExplorer';

async function flushPromises(ticks = 6) {
    for (let i = 0; i < ticks; i++) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
    }
}

const CONTACT_DESCRIBE = {
    name: 'Contact',
    label: 'Contact',
    keyPrefix: '003',
    fields: [
        { name: 'Id', label: 'Contact ID', type: 'id', createable: false, updateable: false, nillable: false },
        {
            name: 'LastName',
            label: 'Last Name',
            type: 'string',
            length: 80,
            createable: true,
            updateable: true,
            nillable: false
        }
    ],
    childRelationships: [{ relationshipName: 'Cases', childSObject: 'Case', field: 'ContactId', cascadeDelete: false }],
    recordTypeInfos: [
        {
            name: 'Master',
            developerName: 'Master',
            recordTypeId: '012000000000000AAA',
            active: true,
            defaultRecordTypeMapping: true
        }
    ]
};

describe('c-sf-metadata-explorer', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
    });

    it('describes selected objects and dispatches openquery and openimport events', async () => {
        const getObjectDescribeFn = jest.fn().mockResolvedValue(CONTACT_DESCRIBE);

        const el = createElement('c-sf-metadata-explorer', { is: SfMetadataExplorer });
        el.bridgeReady = true;
        el.allObjectsList = [
            { name: 'Account', label: 'Account', keyPrefix: '001', custom: false },
            { name: 'Contact', label: 'Contact', keyPrefix: '003', custom: false }
        ];
        el.getObjectDescribeFn = getObjectDescribeFn;
        document.body.appendChild(el);
        await flushPromises();

        await el.selectObject('Contact');
        await flushPromises();

        expect(el.shadowRoot.textContent).toContain('LastName');

        const queryHandler = jest.fn();
        const importHandler = jest.fn();
        el.addEventListener('openquery', queryHandler);
        el.addEventListener('openimport', importHandler);

        const buttons = Array.from(el.shadowRoot.querySelectorAll('lightning-button'));
        buttons.find((b) => b.label === 'Open in Data Export (SOQL)').click();
        buttons.find((b) => b.label === 'Open in Data Import').click();

        expect(queryHandler).toHaveBeenCalledTimes(1);
        expect(queryHandler.mock.calls[0][0].detail.query).toContain('FROM Contact');
        expect(importHandler).toHaveBeenCalledTimes(1);
        expect(importHandler.mock.calls[0][0].detail.objectName).toBe('Contact');
    });
});
