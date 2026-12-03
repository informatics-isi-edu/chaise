import getConfig from '@isrd-isi-edu/chaise/test/e2e/setup/playwright.configuration';

export default getConfig({
  testName: 'default-config/record/sanitize-html',
  configFileName: 'record/sanitize-html.dev.json',
  mainSpecName: 'default-config',
  testMatch: [
    'sanitize-html.spec.ts'
  ]
});
