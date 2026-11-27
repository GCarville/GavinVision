import { createTestWireAdapter } from '@salesforce/wire-service-jest-util';

export const EnclosingTabId = createTestWireAdapter(jest.fn());
export const IsConsoleNavigation = createTestWireAdapter(jest.fn());
export const getFocusedTabInfo = jest.fn(() => Promise.resolve(null));
export const setTabLabel = jest.fn(() => Promise.resolve());
export const setTabIcon = jest.fn(() => Promise.resolve());
