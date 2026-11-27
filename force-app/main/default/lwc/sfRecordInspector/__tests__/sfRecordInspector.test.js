import { createElement } from 'lwc';
import SfRecordInspector from 'c/sfRecordInspector';

async function flushPromises(ticks = 6) {
    for (let i = 0; i < ticks; i++) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
    }
}

const ACCOUNT_DESCRIBE = {
    name: 'Account',
    label: 'Account',
    fields: [
        { name: 'Id', label: 'Account ID', type: 'id', updateable: false },
        { name: 'Name', label: 'Account Name', type: 'string', length: 255, updateable: true },
        {
            name: 'Industry',
            label: 'Industry',
            type: 'picklist',
            updateable: true,
            picklistValues: [{ value: 'Tech', label: 'Tech', active: true }]
        },
        { name: 'Active__c', label: 'Active', type: 'boolean', custom: true, updateable: true }
    ]
};

describe('c-sf-record-inspector', () => {
    afterEach(() => {
        while (document.body.firstChild) {
            document.body.removeChild(document.body.firstChild);
        }
    });

    it('inspects all fields, filters, inline-edits, and invokes confirmWriteFn before saving', async () => {
        const restRequestFn = jest.fn(async (path, method = 'GET') => {
            if (method === 'PATCH') return { body: null };
            return {
                body: {
                    Id: '0015g00000ABCDEAA5',
                    Name: 'Acme Corp',
                    Industry: 'Tech',
                    Active__c: true
                }
            };
        });
        const confirmWriteFn = jest.fn().mockResolvedValue(true);

        const el = createElement('c-sf-record-inspector', { is: SfRecordInspector });
        el.bridgeReady = true;
        el.resolveObjectNameFn = jest.fn().mockResolvedValue('Account');
        el.getObjectDescribeFn = jest.fn().mockResolvedValue(ACCOUNT_DESCRIBE);
        el.restRequestFn = restRequestFn;
        el.confirmWriteFn = confirmWriteFn;
        document.body.appendChild(el);
        await flushPromises();

        await el.inspect('0015g00000ABCDE');
        await flushPromises();

        expect(el.shadowRoot.textContent).toContain('Acme Corp');
        expect(el.shadowRoot.textContent).toContain('0015g00000ABCDEAA5');

        // Enable inline edit and modify Name
        const editBtn = Array.from(el.shadowRoot.querySelectorAll('button.filter-chip')).find((b) =>
            b.textContent.includes('Inline Edit')
        );
        editBtn.click();
        await flushPromises();

        const nameInput = el.shadowRoot.querySelector('input.inline-input[data-field="Name"]');
        expect(nameInput).not.toBeNull();
        nameInput.value = 'Acme Updated';
        nameInput.dispatchEvent(new CustomEvent('input'));
        await flushPromises();

        const saveBtn = Array.from(el.shadowRoot.querySelectorAll('lightning-button')).find(
            (b) => b.label === 'Save Changes'
        );
        saveBtn.click();
        await flushPromises();

        expect(confirmWriteFn).toHaveBeenCalledWith({
            operationType: 'record_save',
            objectName: 'Account',
            recordCount: 1
        });
        expect(restRequestFn).toHaveBeenCalledWith('/sobjects/Account/0015g00000ABCDEAA5', 'PATCH', {
            Name: 'Acme Updated'
        });
    });

    it('locks inline editing when readOnlyMode is enabled', async () => {
        const el = createElement('c-sf-record-inspector', { is: SfRecordInspector });
        el.bridgeReady = true;
        el.readOnlyMode = true;
        el.resolveObjectNameFn = jest.fn().mockResolvedValue('Account');
        el.getObjectDescribeFn = jest.fn().mockResolvedValue(ACCOUNT_DESCRIBE);
        el.restRequestFn = jest.fn().mockResolvedValue({
            body: { Id: '0015g00000ABCDEAA5', Name: 'Acme Corp' }
        });
        document.body.appendChild(el);
        await flushPromises();

        await el.inspect('0015g00000ABCDEAA5');
        await flushPromises();

        const editBtn = Array.from(el.shadowRoot.querySelectorAll('button.filter-chip')).find((b) =>
            b.textContent.includes('Inline Edit')
        );
        expect(editBtn.disabled).toBe(true);
        expect(editBtn.textContent).toContain('Locked (Safe Mode)');
        expect(el.shadowRoot.querySelector('input.inline-input')).toBeNull();
    });

    it('uses SOSL-first quick record finder and falls back to SOQL LIKE when SOSL returns empty', async () => {
        const restRequestFn = jest.fn(async (path) => {
            if (path.startsWith('/search/?q=')) {
                const decoded = decodeURIComponent(path);
                if (decoded.includes('FIND {Acme*}')) {
                    return { body: { searchRecords: [{ Id: '0015g00000ABCDEAA5', Name: 'Acme SOSL' }] } };
                }
                return { body: { searchRecords: [] } };
            }
            return { body: { records: [{ Id: '0015g00000FALLBAA5', Name: 'Fallback Account' }] } };
        });

        const el = createElement('c-sf-record-inspector', { is: SfRecordInspector });
        el.bridgeReady = true;
        el.restRequestFn = restRequestFn;
        document.body.appendChild(el);
        await flushPromises();

        const inputs = el.shadowRoot.querySelectorAll('lightning-input');
        const termInput = Array.from(inputs).find((inp) =>
            String(inp.placeholder || inp.getAttribute('placeholder') || '').includes('Find record')
        );
        termInput.value = 'Acme';
        termInput.dispatchEvent(new CustomEvent('change', { detail: { value: 'Acme' } }));
        await flushPromises();

        const findBtn = Array.from(el.shadowRoot.querySelectorAll('lightning-button')).find((b) => b.label === 'Find');
        findBtn.click();
        await flushPromises();

        expect(restRequestFn.mock.calls[0][0]).toContain('/search/?q=');
        expect(el.shadowRoot.textContent).toContain('Acme SOSL');

        termInput.value = 'Fallback';
        termInput.dispatchEvent(new CustomEvent('change', { detail: { value: 'Fallback' } }));
        await flushPromises();
        findBtn.click();
        await flushPromises();

        expect(restRequestFn.mock.calls.some(([p]) => p.startsWith('/query/?q='))).toBe(true);
        expect(el.shadowRoot.textContent).toContain('Fallback Account');
    });
});
