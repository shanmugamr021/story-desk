// Stand-in for firebase/app inside the Claude page.
export const initializeApp = (_cfg?: unknown) => ({ name: '[DEFAULT]' })
export const getApps = () => [{ name: '[DEFAULT]' }]
