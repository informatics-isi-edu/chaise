import { test, expect } from '@playwright/test';

import PageLocators from '@isrd-isi-edu/chaise/test/e2e/locators/page';
import RecordLocators from '@isrd-isi-edu/chaise/test/e2e/locators/record';
import RecordsetLocators from '@isrd-isi-edu/chaise/test/e2e/locators/recordset';
import RecordeditLocators from '@isrd-isi-edu/chaise/test/e2e/locators/recordedit';
import { APP_NAMES } from '@isrd-isi-edu/chaise/test/e2e/utils/constants';
import { generateChaiseURL } from '@isrd-isi-edu/chaise/test/e2e/utils/page-utils';

const SCHEMA = 'sanitize-html';
const TABLE = 'main';

/**
 * a facet that doesn't match the annotation (so its markdown_name is used), with a file preview marker:
 * {"and":[{"source":"id","choices":["1"],"markdown_name":"**zz** :span:yy:/span:{data-chaise-file-preview=true data-file-url=/zz.txt}"}]}
 */
const FACET_BLOB = 'N4IghgdgJiBcDaoDOB7ArgJwMYFM4gEsYAaELACxQNyTnhAEYQBdUgWzAwGsoUB3CAH0IYNnlggAVJIBeM6QAJYSAA6RYATw2wA9KvXAoYAC5gAtBTAEkOMwDMCAG1sqMOAG4EcfALzGMaDgKRqb2TraYjj46cgB0xgAexgC+IMnMyUA';

/**
 * a custom facet label given as HTML in the url, with a positioned style, an iframe, and a non-image data: link:
 * {"ermrest_path":"id=1","displayname":{"value":"<strong style=\"color:red;position:fixed;top:0;left:0\">cf</strong><iframe src=\"about:blank\"></iframe> <a href=\"data:text/html;base64,PGI+eDwvYj4=\">d</a>","isHTML":true}}
 */
const CFACET_BLOB = 'N4IgpgTgthYM4BcD6AHAhggFiAXCAlgCYC8AjCADQiH5woA2aAngHZpRi6gBua9ArpzwAeRBAD2LAOYACRE3phiAHRABjcfXEQcsQgG4U4uPgT5JOAGb4AHmAMJxKHAAZ9iywleqAfGsvCAPRiklI+wviWEOxgchBqKiBoAEbi-F7JjCwA1r5BkdEcPjLCaDKYsJaJhBhoOAhgNgiBmAhQ9PrJaHBgAGwALBQACgDiAJIA1GAAIgDu3ACaAFb9iT6EQWg+lARwABIAKgCyADK4CBCCAL5XQA';

test.describe.configure({ mode: 'parallel' });

test.describe('Sanitizing rendered HTML', () => {

  test('record page values', async ({ page, baseURL }, testInfo) => {
    await page.goto(generateChaiseURL(APP_NAMES.RECORD, SCHEMA, TABLE, testInfo, baseURL) + '/id=1');
    await RecordLocators.waitForRecordPageReady(page);

    await test.step('iframe attributes are kept', async () => {
      const value = RecordLocators.getColumnValue(page, 'md_iframe');
      await expect.soft(PageLocators.getMarkdownIframe(value)).toHaveAttribute('src', 'about:blank');
      const captionLink = PageLocators.getMarkdownIframeCaptionLink(value);
      await expect.soft(captionLink).toHaveAttribute('href', 'https://example.com/cap');
      await expect.soft(captionLink).toHaveAttribute('download', '');
      await expect.soft(captionLink).toHaveText('Cap & more');
      await expect.soft(PageLocators.getMarkdownIframeFullscreenBtn(value)).toHaveAttribute('target', '_blank');
    });

    await test.step('event handler attributes are dropped', async () => {
      const link = RecordLocators.getColumnValue(page, 'md_attr').locator('a');
      await expect.soft(link).toHaveAttribute('data-test', 'kept');
      await expect.soft(link).not.toHaveAttribute('onclick');
    });

    await test.step('asset filename shows as text', async () => {
      const value = RecordLocators.getColumnValue(page, 'uri');
      await expect.soft(value.locator('a')).toHaveText('<u>zz<u>.txt');
      await expect.soft(value.locator('a')).toHaveClass(/external-link-icon/);
      await expect.soft(value.locator('u')).toHaveCount(0);
    });
  });

  test('facet name from the url', async ({ page, baseURL }, testInfo) => {
    await page.goto(generateChaiseURL(APP_NAMES.RECORDSET, SCHEMA, TABLE, testInfo, baseURL) + '/*::facets::' + FACET_BLOB);
    await RecordsetLocators.waitForRecordsetPageReady(page);

    await test.step('formatting is kept', async () => {
      // the url facet is added after the one defined in the annotation
      await expect.soft(RecordsetLocators.getFacetHeaderById(page, 1).locator('strong')).toHaveText('zz');
      const chipTitle = RecordsetLocators.getFacetFilterTitle(RecordsetLocators.getFacetFilter(page, 0));
      await expect.soft(chipTitle.locator('strong')).toHaveText('zz');
    });

    await test.step('no file preview is added', async () => {
      await expect.soft(PageLocators.getFilePreviewPlaceholders(page)).toHaveCount(0);
    });
  });

  test('custom facet label from the url', async ({ page, baseURL }, testInfo) => {
    await page.goto(generateChaiseURL(APP_NAMES.RECORDSET, SCHEMA, TABLE, testInfo, baseURL) + '/*::cfacets::' + CFACET_BLOB);
    await RecordsetLocators.waitForRecordsetPageReady(page);

    // the custom facet label is the chip value
    const chipValue = RecordsetLocators.getFacetFilterValue(RecordsetLocators.getFacetFilter(page, 0));

    await test.step('formatting is kept, iframe is removed', async () => {
      await expect.soft(chipValue.locator('strong', { hasText: 'cf' })).toHaveCount(1);
      await expect.soft(chipValue.locator('iframe')).toHaveCount(0);
    });

    await test.step('only text styles are kept', async () => {
      const label = chipValue.locator('strong', { hasText: 'cf' });
      await expect.soft(label).toHaveAttribute('style', /color/);
      await expect.soft(label).not.toHaveAttribute('style', /position/);
    });

    await test.step('non-image data: link is removed', async () => {
      await expect.soft(chipValue.locator('a', { hasText: /^d$/ })).not.toHaveAttribute('href');
    });
  });

  test('recordedit filename', async ({ page, baseURL }, testInfo) => {
    await page.goto(generateChaiseURL(APP_NAMES.RECORDEDIT, SCHEMA, TABLE, testInfo, baseURL) + '/id=1');
    await RecordeditLocators.waitForRecordeditPageReady(page);

    await test.step('stored filename shows as text', async () => {
      const input = RecordeditLocators.getTextFileInputForAColumn(page, 'uri', 1);
      await expect.soft(input).toHaveText('<u>zz<u>.txt');
      await expect.soft(input.locator('u')).toHaveCount(0);
    });
  });
});
