import { expect, Locator, Page, test, TestInfo } from '@playwright/test';
import fs from 'fs';

// Locators
import AlertLocators from '@isrd-isi-edu/chaise/test/e2e/locators/alert';
import ExportLocators from '@isrd-isi-edu/chaise/test/e2e/locators/export';
import ModalLocators from '@isrd-isi-edu/chaise/test/e2e/locators/modal';
import NavbarLocators from '@isrd-isi-edu/chaise/test/e2e/locators/navbar';
import PageLocators from '@isrd-isi-edu/chaise/test/e2e/locators/page';
import RecordLocators from '@isrd-isi-edu/chaise/test/e2e/locators/record';
import RecordsetLocators from '@isrd-isi-edu/chaise/test/e2e/locators/recordset';
import RecordeditLocators from '@isrd-isi-edu/chaise/test/e2e/locators/recordedit';

// utils
import { APP_NAMES, DOWNLOAD_FOLDER } from '@isrd-isi-edu/chaise/test/e2e/utils/constants';
import { getCatalogID } from '@isrd-isi-edu/chaise/test/e2e/utils/catalog-utils';

export async function getClipboardContent(page: Page): Promise<string> {
  return await page.evaluate('navigator.clipboard.readText()');
}

export async function getPageURLOrigin(page: Page): Promise<string> {
  return await page.evaluate(() => {
    return document.location.origin;
  });
}

export async function getWindowName(page: Page): Promise<string> {
  return await page.evaluate(() => {
    return window.name;
  });
}

export async function getPageId(page: Page): Promise<string> {
  return await page.evaluate(() => {
    // cast to 'any' typed variable so we can avoid typescript errors
    const windowRef: any = window;
    return windowRef.dcctx.contextHeaderParams.pid;
  });
}

/**
 * generate a url to the chaise app.
 *
 * Notes:
 *   - The URL doesn't have any trailing `/`. if you need to append filter or facets, make sure to start with a `/`.
 *   - if you don't want to specify the schemaName just pass empty string for it.
 */
export function generateChaiseURL(
  appName: APP_NAMES,
  schemaName: string,
  tableName: string,
  testInfo: TestInfo,
  baseURL?: string
): string {
  const schema_table = schemaName.length > 0 ? `${schemaName}:${tableName}` : tableName;
  return `${baseURL ? baseURL : ''}/${appName}/#${getCatalogID(testInfo.project.name)}/${schema_table}`;
}

/**
 * click on the given link and return the opened page instance.
 *
 * @param forceNewTab setting this to true, will ensure "middle clicking" instead of left click.
 *
 * Example:
 *
 * const newPage = await clickNewTabLink(someButton, context);
 *
 * await newPage.waitForURL('someURL');
 *
 * await newPage.close();
 */
export async function clickNewTabLink(locator: Locator, forceNewTab?: boolean) {
  const pagePromise = locator.page().context().waitForEvent('page');
  await locator.click(forceNewTab ? { button: 'middle' } : undefined);
  const newPage = await pagePromise;
  await newPage.bringToFront();
  await newPage.waitForLoadState();
  return newPage;
}

/**
 * click on the given element and verify that it initiated a download
 * @param locator the button that will be clicked
 * @param expectedFileName pass undefined if you don't want to test the actual file path and just test that something was downloaded.
 * @param waitCond if the page takes some time to trigger the download, add the proper wait condition.
 * @param expectedContent if passed, the content of the downloaded file must be the same as this.
 */
export async function clickAndVerifyDownload(
  locator: Locator,
  expectedFileName: string | undefined,
  waitCond?: () => Promise<void>,
  expectedContent?: string
) {
  const downloadPromise = locator.page().waitForEvent('download');
  await locator.click();

  if (waitCond) {
    await waitCond();
  }

  const download = await downloadPromise;
  const filename = download.suggestedFilename();

  // Wait for the download process to complete and save the downloaded file somewhere.
  await download.saveAs(DOWNLOAD_FOLDER + '/' + filename);

  if (expectedFileName) {
    expect.soft(filename).toEqual(expectedFileName);
  }

  if (expectedContent !== undefined) {
    expect.soft(fs.readFileSync(DOWNLOAD_FOLDER + '/' + filename, 'utf8')).toEqual(expectedContent);
  }

  await download.delete();
}

/**
 * hover over an element and make sure it shows the expected tooltip
 *
 * Notes:
 *  - To make sure the tooltip goes away after this test, we're hovering over a different element after testing the tooltip.
 *    The hover element is either passed to the function or we pick a default one based on the appName.
 *
 * @param locator the element with the tooltip
 * @param expectedTooltip the expected value that is used in a `toHaveText`. so if a string is passed, we expect a full match.
 * @param appName the name of the app. Used for figuring out the default "hover element".
 * @param hoverEl the element that we should hover over so the tooltip disapears. if undefined, we will pick a default element based on the app.
 */
export async function testTooltip(
  locator: Locator,
  expectedTooltip: string | RegExp,
  appName: APP_NAMES,
  isSoft?: boolean,
  hoverEl?: Locator
) {
  await locator.hover();

  const el = PageLocators.getTooltipContainer(locator.page());

  const expectFn = isSoft ? expect.soft : expect;

  await expectFn(el).toBeVisible();
  await expectFn(el).toHaveText(expectedTooltip);

  // hover over an element that we know doesn't have tooltip to remove the tooltip
  if (!hoverEl) {
    switch (appName) {
      case APP_NAMES.RECORD:
        hoverEl = RecordLocators.getEntityTitleElement(locator.page());
        break;
      case APP_NAMES.RECORDSET:
        hoverEl = RecordsetLocators.getTotalCount(locator.page());
        break;
      case APP_NAMES.RECORDEDIT:
        hoverEl = RecordeditLocators.getRequiredInfoEl(locator.page());
        break;
      default:
        // TODO what about other apps
        hoverEl = locator.page().locator('.app-container');
        break;
    }
  }
  await hoverEl.hover();
  await expectFn(el).not.toBeAttached();
}

/**
 * This function should be used when we expect browser to call the focus event.
 * in playwright all opened tabs are focused and focus is never lost.
 * so we have to manually call focus on the page.
 */
export async function manuallyTriggerFocus(page: Page) {
  await page.evaluate(() => document.dispatchEvent(new Event('focus', { bubbles: true })));
}

export async function testButtonState(
  button: Locator,
  useSoftExpect: boolean,
  isVisible: boolean,
  isDisabled?: boolean,
  label?: string
) {
  const expectFn = useSoftExpect ? expect.soft : expect;

  if (!isVisible) {
    await expectFn(button).not.toBeVisible();
    return;
  }

  await expectFn(button).toBeVisible();

  if (typeof isDisabled === 'boolean') {
    if (isDisabled) {
      await expectFn(button).toBeDisabled();
    } else {
      await expectFn(button).not.toBeDisabled();
    }
  }

  if (label) {
    await expectFn(button).toHaveText(label);
  }
}

export async function deleteDownloadedFiles(filePaths: string[]) {
  filePaths.forEach((path: string) => {
    if (fs.existsSync(path)) {
      // delete if there is any existing file with same name
      fs.unlinkSync(path);
      console.log(`file: ${path} has been removed`);
    }
  });
}

/**
 * function to test the export dropdown on record and recordset pages. If filenames has 3 values in it, then the
 * 3rd test below will run checking the "configurations" submenu option
 *
 * @param fileNames string names for files to verify have downloaded
 */
export async function testExportDropdown(page: Page, fileNames: string[], app: APP_NAMES) {
  const csvText = app === APP_NAMES.RECORDSET ? 'Search results (CSV)' : 'This record (CSV)';

  await test.step(`should have ${fileNames.length} options in the export dropdown menu.`, async () => {
    const exportButton = ExportLocators.getExportDropdown(page);

    await exportButton.click();
    await expect.soft(ExportLocators.getExportOptions(page)).toHaveCount(fileNames.length);
    // close the dropdown
    await exportButton.click();
  });

  await test.step(`should have "${csvText}" as a download option and download the file.`, async () => {
    await ExportLocators.getExportDropdown(page).click();

    const csvOption = ExportLocators.getExportOption(page, csvText);
    await expect.soft(csvOption).toHaveText(csvText);

    await clickAndVerifyDownload(csvOption, fileNames[0]);
  });

  await test.step('should have "BDBag" as a download option and download the file.', async () => {
    await ExportLocators.getExportDropdown(page).click();

    const bagOption = ExportLocators.getExportOption(page, 'BDBag');
    await expect.soft(bagOption).toHaveText('BDBag');

    const modal = ModalLocators.getExportModal(page);
    /*
     * hold the export request until the progress modal is visible, so a fast export can't close it first.
     * keep this soft: a hard expect would throw inside the route handler and the request would never continue.
     */
    await page.route((url) => url.pathname.endsWith('/bdbag'), async (route) => {
      await expect.soft(modal).toBeVisible();
      await route.continue();
    }, { times: 1 });

    await clickAndVerifyDownload(bagOption, fileNames[1], async () => {
      await expect.soft(modal).not.toBeAttached({ timeout: 30_000 });
    });
  });

  // NOTE: this is specific to the tests done in record/presentation.spec.ts and recordset/presentation.spec.ts
  if (fileNames.length > 2) {
    await test.step('should have "Configurations" option that opens a submenu to download the config file.', async () => {
      await ExportLocators.getExportDropdown(page).click();

      const configOption = ExportLocators.getExportOption(page, 'configurations');
      await expect.soft(configOption).toHaveText('Configurations');

      await configOption.click();

      await expect.soft(ExportLocators.getExportSubmenuOptions(page)).toHaveCount(1);

      const bdBagSubmenu = ExportLocators.getExportSubmenuOption(page, 'BDBag');
      await expect.soft(bdBagSubmenu).toBeVisible();

      await clickAndVerifyDownload(bdBagSubmenu, fileNames[2]);

      /**
       * hover over to make the dropdown menu tooltip OverlayTrigger trigger so it will hide when another tooltip is shown in a later test

       *
       * NOTE: this is only an issue when `NODE_ENV="development"` since we are adding "focus" event for tooltips
       *   this has no harm if the tooltip is not showing (node environment is production)
       *   see /src/components/tooltip.tsx for more info
       */
      await ExportLocators.getExportDropdown(page).hover();
    });
  }
}

/**
 * Click on an element and move to a given destionation.
 *
 * Issues:
 * - While this function works and is deterministic, it might not do exactly what you would expect. For example if you
 *   use this for testing ChaiseDroppable component, depending on the size of the elements the dragged element might not
 *   end up in the droppable position. This is because while an element is being dragged, the position of other elements
 *   also changes. So the original position of "droppable" (where we want the element to go) might not correspond with
 *   the actual order of elements. For example assume we have Item1, Item2, and Item3 in a ChaiseDroppable, and we want to
 *   move Item1 to the position of Item3. Depending on the size of items, calling this function might either change the order
 *   to Item2, Item1, Item3 or Item2, Item3, Item1.
 * - This function cannot properly handle scrolling and dragging.
 *
 * https://github.com/microsoft/playwright/issues/20254#issuecomment-1771669110
 * @param page
 * @param draggable
 * @param droppable
 */
export async function dragAndDropWithScroll(page: Page, draggable: Locator, droppable: Locator) {
  await draggable.scrollIntoViewIfNeeded();
  const box = (await droppable.boundingBox())!;
  await draggable.hover();

  await page.mouse.down();
  await droppable.scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
    steps: 5,
  });
  await page.mouse.up();
  await page.waitForTimeout(100);
}


/**
 * Test the "go to snapshot" feature on the navbar.
 * The button is visible on navbar for record and recordset apps, that's why I created the function here.
 */
export async function testGoToSnapshotNavbarFeature(page: Page, appName: APP_NAMES) {
  const navbar = NavbarLocators.getContainer(page);
  const navbarBtn = NavbarLocators.getGoToSnapshotNavbarButton(page);
  const formElements = NavbarLocators.goTOSnapshotFormElements(page);
  const labelElements = NavbarLocators.getGoToSnapshotOrLiveToggleElements(page);
  const versionInfo = PageLocators.getVersionInfoElements(page);
  const alert = AlertLocators.getWarningAlert(page);

  await test.step('snapshot dropdown should be present', async () => {
    await expect.soft(navbar).toBeVisible();
    await expect.soft(navbarBtn).toBeVisible();
  });

  await test.step('clicking on snapshot dropdown should open the snapshot form', async () => {
    await navbarBtn.click();
    await expect.soft(formElements.form).toBeVisible();
    await expect.soft(labelElements.label).toHaveText('Show snapshot from:');
  });

  await test.step('clicking on now and apply should go to a versioned link.', async () => {
    await formElements.nowBtn.click();
    await formElements.applyBtn.click();

    await page.waitForURL(`**/${appName}**`);
    await expect.soft(alert).toBeVisible();
    await expect.soft(alert).toContainText('Displaying the nearest available snapshot');
    await expect.soft(alert).toContainText('to the requested time of ');
  });

  await test.step('version info should be visible and should be able to go back to live version', async () => {
    await expect.soft(versionInfo.container).toBeVisible();
    await expect.soft(versionInfo.liveBtn).toBeVisible();
    await versionInfo.liveBtn.click();

    await page.waitForURL(`**/${appName}**`);
    await expect.soft(versionInfo.container).not.toBeVisible();
  });

  await test.step('go to snapshot again and use show live on dropdown', async () => {
    await navbarBtn.click();
    await expect.soft(formElements.form).toBeVisible();
    await formElements.nowBtn.click();
    await formElements.applyBtn.click();

    await page.waitForURL(`**/${appName}**`);
    if (appName === APP_NAMES.RECORDSET) {
      await RecordsetLocators.waitForRecordsetPageReady(page);
    } else if (appName === APP_NAMES.RECORD) {
      await RecordLocators.waitForRecordPageReady(page);
    }
    await expect.soft(versionInfo.container).toBeVisible();

    await navbarBtn.click();
    await expect.soft(formElements.form).toBeVisible();
    await expect.soft(labelElements.label).toBeVisible();

    // open the dropdown
    await labelElements.toggle.click();
    await labelElements.liveItem.click();
    await expect.soft(labelElements.label).toContainText('Showlive data');
    await expect.soft(formElements.dateInput).toBeDisabled();
    await expect.soft(formElements.timeInput).toBeDisabled();

    await formElements.applyBtn.click();
    await page.waitForURL(`**/${appName}**`);
    await RecordsetLocators.waitForRecordsetPageReady(page);

    await expect.soft(versionInfo.container).not.toBeVisible();
  });
}
