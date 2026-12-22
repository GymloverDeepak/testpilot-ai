// Reviewed Playwright automation for SauceDemo (https://www.saucedemo.com/), the
// public practice store by Sauce Labs. Built from an inspection of the live site
// on 2026-12-18. AI-generated test cases are never turned into code: each approved
// test case is matched to one of these hand-written scenarios, or blocked.
//
// SauceDemo is a demo site made for test automation. The scenarios only sign in
// with its published demo accounts, browse, use the cart and the simulated
// checkout (no real orders or payments). "About" (an external link) and
// "Reset App State" are never used.

// Published on the SauceDemo login page itself; not secrets.
const DEMO_USER = 'standard_user';
const LOCKED_USER = 'locked_out_user';
const DEMO_PASSWORD = 'secret_sauce';

const $ = (testId) => `[data-test="${testId}"]`;
const money = (text) => {
  const match = /\$\s*([\d,]+\.\d{2})/.exec(text || '');
  return match ? Number(match[1].replace(/,/g, '')) : NaN;
};
const fmt = (n) => `$${n.toFixed(2)}`;
const textOf = async (locator) => ((await locator.count()) ? (await locator.first().innerText()).trim() : '');

// ----- shared steps -----

async function openLogin(page, t) {
  t.step(`Open ${t.baseUrl}/`);
  await page.goto(`${t.baseUrl}/`);
  await page.locator($('login-button')).waitFor();
}

async function submitLogin(page, t, username, password) {
  t.step(`Sign in as "${username}"`);
  await page.locator($('username')).fill(username);
  await page.locator($('password')).fill(password);
  await page.locator($('login-button')).click();
}

async function signIn(page, t, { adapted = true } = {}) {
  await openLogin(page, t);
  if (adapted && t.testData && /email|password/i.test(t.testData)) {
    t.note('Test data adapted: SauceDemo signs in with its published demo account standard_user; the e-mail/password in the test data cannot be used.');
  }
  await submitLogin(page, t, DEMO_USER, DEMO_PASSWORD);
  await page.locator($('inventory-list')).waitFor();
  t.step('Products page is shown');
}

const onLoginPage = async (page) => (await page.locator($('login-button')).count()) > 0;
const errorText = (page) => textOf(page.locator($('error')));

async function openMenu(page, t) {
  t.step('Open the navigation menu');
  await page.locator('#react-burger-menu-btn').click();
  await page.locator($('logout-sidebar-link')).waitFor({ state: 'visible' });
  // The menu slides in from the left (about 0.5 s); wait until it is fully on screen.
  await page
    .waitForFunction(() => (document.querySelector('[data-test="logout-sidebar-link"]')?.getBoundingClientRect().x ?? -1) >= 0, null, { timeout: 3000 })
    .catch(() => t.warn('The menu did not finish opening within 3 s.'));
}

async function addProducts(page, t, slugs) {
  for (const slug of slugs) {
    t.step(`Add "${slug}" to the cart`);
    await page.locator($(`add-to-cart-${slug}`)).click();
  }
}

async function goToCart(page, t) {
  t.step('Open the cart');
  await page.locator($('shopping-cart-link')).click();
  await page.locator($('cart-list')).waitFor();
}

async function fillCheckoutInformation(page, t, { firstName = 'Test', lastName = 'User', postalCode = '12345' } = {}) {
  t.step(`Enter checkout information (first name "${firstName}", last name "${lastName}", postal code "${postalCode}") and continue`);
  await page.locator($('firstName')).fill(firstName);
  await page.locator($('lastName')).fill(lastName);
  await page.locator($('postalCode')).fill(postalCode);
  await page.locator($('continue')).click();
}

async function checkoutToOverview(page, t, slugs) {
  await addProducts(page, t, slugs);
  await goToCart(page, t);
  t.step('Select Checkout');
  await page.locator($('checkout')).click();
  await page.locator($('firstName')).waitFor();
  await fillCheckoutInformation(page, t);
  await page.locator($('finish')).waitFor();
  t.step('Checkout overview is shown');
}

async function readOverview(page) {
  const itemPrices = await page.locator($('inventory-item-price')).allInnerTexts();
  return {
    items: itemPrices.map(money),
    itemTotal: money(await textOf(page.locator($('subtotal-label')))),
    tax: money(await textOf(page.locator($('tax-label')))),
    total: money(await textOf(page.locator($('total-label')))),
    shipping: await textOf(page.locator($('shipping-info-value'))),
  };
}

const SORTS = [
  { pattern: /low to high|lowest|ascending price|cheapest/, value: 'lohi', label: 'Price (low to high)', key: 'price', dir: 1 },
  { pattern: /high to low|highest|descending price/, value: 'hilo', label: 'Price (high to low)', key: 'price', dir: -1 },
  { pattern: /z to a|z-a|reverse alphabet/, value: 'za', label: 'Name (Z to A)', key: 'name', dir: -1 },
  { pattern: /a to z|a-z|alphabet/, value: 'az', label: 'Name (A to Z)', key: 'name', dir: 1 },
];

// ----- scenarios (first match wins, so specific ones come first) -----

const scenarios = [
  {
    id: 'login-locked-user',
    title: 'Locked-out demo account cannot sign in',
    verifies: 'The locked_out_user account is refused with an error and stays on the login page.',
    matches: (tc, text) => /locked[- ]?out (user|account)|locked (user|account)/.test(text),
    async run(page, t) {
      await openLogin(page, t);
      await submitLogin(page, t, LOCKED_USER, DEMO_PASSWORD);
      await page.locator($('error')).waitFor();
      const message = await errorText(page);
      t.check('An error explains the account is locked', /locked out/i.test(message), `Error shown: "${message}".`);
      t.check('User stays on the login page', await onLoginPage(page), `URL: ${page.url()}.`);
    },
  },
  {
    id: 'logout-back-button',
    title: 'Log out, then browser Back does not show protected pages',
    verifies: 'Logout returns to the login page and Back does not reveal the products page.',
    // Title only: the module "User Login and Logout" also names login test cases.
    matches: (tc) => /log ?out|sign ?out/i.test(tc.title || ''),
    async run(page, t) {
      await signIn(page, t);
      await openMenu(page, t);
      t.step('Select Logout');
      await page.locator($('logout-sidebar-link')).click();
      await page.locator($('login-button')).waitFor();
      t.check('Logout returns to the login page', await onLoginPage(page), `URL after logout: ${page.url()}.`);
      t.step('Press the browser Back button');
      await page.goBack();
      await page.waitForTimeout(1000);
      const protectedVisible = (await page.locator($('inventory-list')).count()) > 0;
      const message = await errorText(page);
      t.check(
        'After Back, protected pages are not shown',
        !protectedVisible && (await onLoginPage(page)),
        protectedVisible ? `The products page is visible again (${page.url()}).` : `Login page shown${message ? ` with "${message}"` : ''}.`
      );
    },
  },
  {
    id: 'login-required-fields',
    title: 'Login requires username and password',
    verifies: 'Submitting the login form empty shows a "required" error.',
    matches: (tc, text) => /(login|sign in).*(empty|blank|required|missing)|(empty|blank|missing).*(username|password|credentials)/.test(text),
    async run(page, t) {
      await openLogin(page, t);
      t.step('Select Login with empty fields');
      await page.locator($('login-button')).click();
      const message = await errorText(page);
      t.check('A required-field error is shown', /required/i.test(message), `Error shown: "${message}".`);
      t.check('User stays on the login page', await onLoginPage(page), `URL: ${page.url()}.`);
    },
  },
  {
    id: 'login-invalid',
    title: 'Login with wrong credentials is refused',
    verifies: 'A wrong password shows a generic error and keeps the user on the login page.',
    matches: (tc, text) => /(invalid|incorrect|wrong|bad)[^:]*(credential|password|login)|(login|sign in)[^:]*(invalid|incorrect|wrong)/.test(text),
    async run(page, t) {
      await openLogin(page, t);
      t.note('Test data adapted: SauceDemo uses usernames, so the demo username standard_user is used with a wrong password.');
      await submitLogin(page, t, DEMO_USER, 'wrong_password');
      await page.locator($('error')).waitFor();
      const message = await errorText(page);
      t.check('An error message is shown', message.length > 0, `Error shown: "${message}".`);
      t.check('User stays on the login page', await onLoginPage(page) && !(await page.locator($('inventory-list')).count()), `URL: ${page.url()}.`);
      if (t.expects(/without revealing|generic|which field/i)) {
        const reveals = /password is (incorrect|wrong|invalid)|(username|user|email) (is )?(incorrect|wrong|invalid|unknown|not found)|no such user/i.test(message);
        t.check('The message does not reveal which field was wrong', !reveals, `Message: "${message}".`);
      }
    },
  },
  {
    id: 'login-valid',
    title: 'Sign in with valid demo credentials',
    verifies: 'Valid credentials open the products page.',
    matches: (tc, text) => /(login|log in|sign in|signin)/.test(text) && /valid|success|correct/.test(text),
    async run(page, t) {
      await signIn(page, t);
      t.check('Signed in and the products page opens', page.url().includes('/inventory.html'), `URL: ${page.url()}.`);
      if (t.expects(/first name|user'?s name|name in the header|welcome/i)) {
        // Visible header text only: the closed navigation menu also lives inside the header element.
        const logo = await textOf(page.locator('.app_logo'));
        const headerText = (await textOf(page.locator($('primary-header')))).replace(
          /Open Menu|Close Menu|All Items|Dynamic Catalog|About|Logout|Reset App State/g,
          ''
        );
        const showsName = /standard_user|welcome/i.test(headerText);
        t.check(
          "The header shows the signed-in user's name",
          showsName,
          showsName ? 'A user name is shown in the header.' : `The header shows only the store name "${logo}" and the cart; SauceDemo does not display the user's name.`
        );
      }
    },
  },
  {
    id: 'guest-access-guard',
    title: 'Guests are sent to the login page',
    verifies: 'Opening a protected page without signing in redirects to the login page.',
    matches: (tc, text) => /guest|not signed in|without (signing|logging) in|access guard|protected page|unauthenticated/.test(text),
    async run(page, t) {
      const target = t.expects(/checkout/i) || /checkout/i.test(t.testCase.title) ? '/checkout-step-one.html' : '/inventory.html';
      t.note('SauceDemo guests cannot add items to a cart, so the protected page is opened directly.');
      t.step(`Open ${t.baseUrl}${target} without signing in`);
      await page.goto(`${t.baseUrl}${target}`);
      await page.locator($('login-button')).waitFor();
      const message = await errorText(page);
      t.check('The guest is redirected to the login page', await onLoginPage(page), `URL: ${page.url()}${message ? `; message "${message}"` : ''}.`);
      if (t.expects(/returned to (the )?checkout|then returned|back to (the )?checkout|returned .*after/i)) {
        await submitLogin(page, t, DEMO_USER, DEMO_PASSWORD);
        await page.locator($('inventory-list')).or(page.locator($('firstName'))).first().waitFor();
        const returned = page.url().includes('checkout');
        t.check('After signing in, the user is returned to checkout', returned, `After signing in the browser opened ${page.url()}.`);
      }
    },
  },
  {
    id: 'logo-navigation',
    title: 'Store logo leads back to the products page',
    verifies: 'Selecting the header logo on another page opens the products page.',
    matches: (tc, text) => /logo/.test(text),
    async run(page, t) {
      await signIn(page, t);
      await goToCart(page, t);
      t.step('Select the "Swag Labs" logo in the header');
      await page.locator('.app_logo').click();
      await page.waitForTimeout(1000);
      const home = page.url().includes('/inventory.html');
      t.check('The products (home) page opens', home, home ? `URL: ${page.url()}.` : `Still on ${page.url()}; the logo is not a link.`);
    },
  },
  {
    id: 'unknown-page',
    title: 'Unknown address handling',
    verifies: 'Opening an address that does not exist shows an error page with a way back.',
    matches: (tc, text) => /unknown (address|page|url)|page not found|not found page|non-?existent (page|url)|404/.test(text),
    async run(page, t) {
      const path = '/nonexistentpage';
      t.step(`Open ${t.baseUrl}${path}`);
      const response = await page.goto(`${t.baseUrl}${path}`);
      await page.waitForTimeout(1000);
      const body = (await page.locator('body').innerText()).trim();
      t.step(`HTTP status ${response?.status() ?? 'unknown'}; page text: "${body.slice(0, 120)}"`);
      t.check(
        'An error page explains the address does not exist',
        /not found|404|does not exist|doesn't exist/i.test(body),
        body ? `Page text: "${body.slice(0, 160)}".` : `HTTP ${response?.status()} with an empty page.`
      );
      if (t.expects(/link|homepage|home page/i)) {
        const links = await page.locator('a[href]').count();
        t.check('The page offers a link back to the homepage', links > 0, `${links} link(s) on the page.`);
      }
    },
  },
  {
    id: 'mobile-menu',
    title: 'Mobile layout and navigation menu',
    verifies: 'At a phone-sized viewport the page has no horizontal scrolling and the menu opens with usable links.',
    matches: (tc, text) => /mobile|responsive|small screen|viewport/.test(text),
    async run(page, t) {
      const size = /(\d{3,4})\s*[x×]\s*(\d{3,4})/.exec(t.testData);
      const viewport = size ? { width: Number(size[1]), height: Number(size[2]) } : { width: 375, height: 667 };
      t.step(`Set the viewport to ${viewport.width}x${viewport.height}`);
      await page.setViewportSize(viewport);
      await signIn(page, t);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      t.check('The layout fits the screen width (no horizontal scrolling)', overflow <= 1, `Horizontal overflow: ${overflow}px.`);
      await openMenu(page, t);
      const links = page.locator('[data-test$="-sidebar-link"]');
      const names = (await links.allInnerTexts()).map((s) => s.trim()).filter(Boolean);
      let allInside = true;
      for (let i = 0; i < (await links.count()); i++) {
        const box = await links.nth(i).boundingBox();
        if (!box || box.x < 0 || box.x + box.width > viewport.width + 1) allInside = false;
      }
      t.check('The menu opens and its links are visible on screen', names.length > 0 && allInside, `Menu links: ${names.join(', ') || 'none'}.`);
    },
  },
  {
    id: 'product-sorting',
    title: 'Sort products',
    verifies: 'The sort menu re-orders the products by the chosen option.',
    matches: (tc, text) => /\bsort/.test(text),
    async run(page, t) {
      const text = `${t.testCase.title} ${t.testData} ${t.expected}`.toLowerCase();
      const sort = SORTS.find((s) => s.pattern.test(text));
      if (!sort) {
        t.unverifiable('Products are sorted by the requested option', 'The test case does not name a sort option SauceDemo offers.');
        return;
      }
      await signIn(page, t);
      t.step(`Choose "${sort.label}" in the sort menu`);
      await page.locator($('product-sort-container')).selectOption(sort.value);
      const values =
        sort.key === 'price'
          ? (await page.locator($('inventory-item-price')).allInnerTexts()).map(money)
          : (await page.locator($('inventory-item-name')).allInnerTexts()).map((s) => s.trim());
      const sorted = [...values].sort((a, b) => (sort.key === 'price' ? a - b : a.localeCompare(b)) * sort.dir);
      const ok = values.length > 1 && values.every((v, i) => v === sorted[i]);
      const shown = sort.key === 'price' ? values.map(fmt).join(', ') : values.join(', ');
      t.check(`Products are ordered by ${sort.label}`, ok, `Order shown: ${shown}.`);
    },
  },
  {
    id: 'product-listing',
    title: 'Product listing content',
    verifies: 'Each product card shows an image, name, price ($0.00 format) and an Add to cart button.',
    matches: (tc, text) => /product listing|listing display|product cards|products page|product list/.test(text),
    async run(page, t) {
      await signIn(page, t);
      const cards = page.locator($('inventory-item'));
      const count = await cards.count();
      let complete = 0;
      for (let i = 0; i < count; i++) {
        const card = cards.nth(i);
        const hasImage = (await card.locator('img').count()) > 0;
        const name = await textOf(card.locator($('inventory-item-name')));
        const price = await textOf(card.locator($('inventory-item-price')));
        const hasButton = (await card.locator('button').filter({ hasText: /add to cart/i }).count()) > 0;
        if (hasImage && name && /^\$\d+\.\d{2}$/.test(price) && hasButton) complete++;
      }
      t.check('Every product card has an image, name, $0.00 price and Add to cart button', count > 0 && complete === count, `${complete} of ${count} cards complete.`);
      if (t.expects(/12|per page/i)) t.check('At most 12 products are shown on the page', count <= 12, `${count} products shown.`);
      if (t.expects(/pagination|next|previous|page numbers/i)) {
        const pager = await page.locator('nav[aria-label*="pagination" i], .pagination, [data-test*="pagination"]').count();
        const pageButtons = await page.getByRole('button', { name: /^(next|previous)$/i }).count();
        t.check('Pagination controls are present', pager + pageButtons > 0, `No pagination controls; all ${count} products are on one page.`);
      }
    },
  },
  {
    id: 'product-details',
    title: 'Product details page',
    verifies: 'Selecting a product opens its details page with name, image, description and price.',
    matches: (tc, text) => /product details|details (page|view)|product page/.test(text),
    async run(page, t) {
      await signIn(page, t);
      const listedName = await textOf(page.locator($('inventory-item-name')));
      t.step(`Select the product "${listedName}"`);
      await page.locator($('inventory-item-name')).first().click();
      await page.locator($('back-to-products')).waitFor();
      const name = await textOf(page.locator($('inventory-item-name')));
      const desc = await textOf(page.locator($('inventory-item-desc')));
      const price = await textOf(page.locator($('inventory-item-price')));
      const image = await page.locator('img.inventory_details_img').count();
      t.check(
        'The details page shows the product name, image, description and price',
        page.url().includes('inventory-item.html') && name === listedName && Boolean(desc) && /^\$\d+\.\d{2}$/.test(price) && image > 0,
        `"${name}", ${price}, ${image} image(s), description ${desc ? 'present' : 'missing'}.`
      );
      if (t.expects(/stock/i)) {
        const body = await page.locator('body').innerText();
        t.check('A stock status is shown', /in stock|out of stock|available/i.test(body), 'No stock status on the details page.');
      }
      if (t.expects(/quantity/i)) {
        const selector = await page.locator('input[type="number"], select[name*="quantity" i], [data-test*="quantity"]').count();
        t.check('A quantity selector (default 1) is shown', selector > 0, 'No quantity selector; only an "Add to cart" button.');
      }
    },
  },
  {
    id: 'remove-from-cart',
    title: 'Remove a product from the cart',
    verifies: 'Removing the only cart item empties the cart and clears the badge.',
    matches: (tc, text) => /remove/.test(text) && /cart/.test(text),
    async run(page, t) {
      await signIn(page, t);
      await addProducts(page, t, ['sauce-labs-backpack']);
      await goToCart(page, t);
      t.check('The product is listed in the cart', (await page.locator(`${$('cart-list')} ${$('inventory-item')}`).count()) === 1, '1 item in the cart before removing.');
      t.step('Select Remove on the cart line');
      await page.locator($('remove-sauce-labs-backpack')).click();
      const left = await page.locator(`${$('cart-list')} ${$('inventory-item')}`).count();
      const badge = await page.locator($('shopping-cart-badge')).count();
      t.check('The item is removed and the cart badge disappears', left === 0 && badge === 0, `${left} item(s) left; badge ${badge ? 'still shown' : 'not shown'}.`);
      if (t.expects(/subtotal/i)) {
        const subtotal = await page.locator('text=/subtotal/i').count();
        t.check('The cart shows an updated subtotal', subtotal > 0, 'The cart page has no subtotal.');
      }
    },
  },
  {
    id: 'add-to-cart',
    title: 'Add a product to the cart',
    verifies: 'Adding a product updates the cart badge and the product appears in the cart.',
    matches: (tc, text) => /add(ing)? to (the )?cart|cart badge/.test(text),
    async run(page, t) {
      await signIn(page, t);
      await addProducts(page, t, ['sauce-labs-backpack']);
      const badge = await textOf(page.locator($('shopping-cart-badge')));
      t.check('The cart badge updates immediately to 1', badge === '1', `Badge shows "${badge || 'nothing'}".`);
      if (t.expects(/same|again|existing|increase|consolidat/i)) {
        const canAddAgain = (await page.locator($('add-to-cart-sauce-labs-backpack')).count()) > 0;
        if (canAddAgain) {
          t.unverifiable('Adding the same product again increases its quantity', 'The product could be added again but SauceDemo shows no quantity to compare.');
        } else {
          t.unverifiable(
            'Adding the same product again increases its quantity',
            'After adding, the button changes to "Remove"; SauceDemo does not allow adding the same product twice.'
          );
        }
      }
      await goToCart(page, t);
      const quantity = await textOf(page.locator($('item-quantity')));
      t.check('The product is in the cart with quantity 1', quantity === '1', `Cart quantity: "${quantity}".`);
    },
  },
  {
    id: 'order-confirmation',
    title: 'Complete an order (simulated checkout)',
    verifies: 'Finishing checkout shows the confirmation page and empties the cart.',
    matches: (tc, text) => /order confirmation|place (the )?order|complete (the )?(order|purchase)|finish checkout|confirmation page/.test(text),
    async run(page, t) {
      await signIn(page, t);
      await checkoutToOverview(page, t, ['sauce-labs-backpack']);
      t.step('Select Finish (SauceDemo simulates the order; nothing is purchased)');
      await page.locator($('finish')).click();
      await page.locator($('complete-header')).waitFor();
      const header = await textOf(page.locator($('complete-header')));
      const body = await page.locator('body').innerText();
      t.check('The order confirmation page is shown', /thank you/i.test(header), `Heading: "${header}".`);
      if (t.expects(/cart.*empt|empt.*cart/i)) {
        const badge = await page.locator($('shopping-cart-badge')).count();
        t.check('The cart is emptied', badge === 0, badge ? 'The cart badge is still shown.' : 'No cart badge after the order.');
      }
      if (t.expects(/order number|order id|order #/i)) t.check('An order number is shown', /order (number|no\.?|#|id)\s*[:#]?\s*\w*\d/i.test(body), 'No order number on the confirmation page.');
      if (t.expects(/shipping address/i)) t.check('The shipping address is shown', /address/i.test(body), 'No shipping address on the confirmation page.');
      if (t.expects(/delivery date|estimated delivery/i)) t.check('An estimated delivery date is shown', /\b\d{1,2}[/.-]\d{1,2}|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d/i.test(body), 'No delivery date on the confirmation page.');
      if (t.expects(/refresh/i)) {
        t.step('Reload the confirmation page');
        await page.reload();
        await page.waitForTimeout(800);
        t.check('Reloading keeps the confirmation page without errors', /thank you/i.test(await textOf(page.locator($('complete-header')))), `URL after reload: ${page.url()}.`);
        t.unverifiable('Reloading does not create a second order', 'SauceDemo keeps no order records, so duplicate orders cannot be observed.');
      }
    },
  },
  {
    id: 'checkout-totals',
    title: 'Checkout totals, tax and shipping',
    verifies: 'The checkout overview adds up item prices and tax correctly.',
    matches: (tc, text) => /checkout/.test(text) && /total|tax|shipping (cost|fee)|free shipping/.test(text),
    async run(page, t) {
      await signIn(page, t);
      await checkoutToOverview(page, t, ['sauce-labs-backpack', 'sauce-labs-fleece-jacket']);
      const big = await readOverview(page);
      const sum = Math.round(big.items.reduce((a, b) => a + b, 0) * 100) / 100;
      t.step(`Overview: items ${big.items.map(fmt).join(' + ')}, item total ${fmt(big.itemTotal)}, tax ${fmt(big.tax)}, total ${fmt(big.total)}, shipping "${big.shipping}"`);
      t.check('Item total equals the sum of the item prices', Math.abs(sum - big.itemTotal) < 0.005, `Items add up to ${fmt(sum)}; item total shown ${fmt(big.itemTotal)}.`);
      if (t.expects(/8 ?%|tax/i)) {
        const expectedTax = Math.round(big.itemTotal * 8) / 100;
        t.check('Tax is 8% of the item total', Math.abs(expectedTax - big.tax) < 0.005, `Tax shown ${fmt(big.tax)}; 8% of ${fmt(big.itemTotal)} is ${fmt(expectedTax)}.`);
      }
      if (t.expects(/shipping/i)) {
        const noFee = Math.abs(big.total - (big.itemTotal + big.tax)) < 0.005;
        t.check(`Order over $50.00 has no shipping charge`, big.itemTotal > 50 && noFee, `Total ${fmt(big.total)} = item total + tax; shipping shown as "${big.shipping}".`);
        t.step('Cancel, remove the fleece jacket and check out again with one item under $50.00');
        await page.locator($('cancel')).click();
        await page.locator($('remove-sauce-labs-fleece-jacket')).click();
        await goToCart(page, t);
        await page.locator($('checkout')).click();
        await page.locator($('firstName')).waitFor();
        await fillCheckoutInformation(page, t);
        await page.locator($('finish')).waitFor();
        const small = await readOverview(page);
        const fee = Math.round((small.total - small.itemTotal - small.tax) * 100) / 100;
        t.check(
          'Order under $50.00 is charged $5.99 shipping',
          small.itemTotal < 50 && Math.abs(fee - 5.99) < 0.005,
          `Item total ${fmt(small.itemTotal)}, tax ${fmt(small.tax)}, total ${fmt(small.total)}: shipping charged ${fmt(fee)} ("${small.shipping}").`
        );
      }
    },
  },
  {
    id: 'checkout-information-validation',
    title: 'Checkout information validation',
    verifies: 'Checkout step one requires first name, last name and postal code, and rejects invalid values.',
    matches: (tc, text) => /(shipping address|checkout information|your information|address)/.test(text) && /valid|required/.test(text),
    async run(page, t) {
      await signIn(page, t);
      await addProducts(page, t, ['sauce-labs-backpack']);
      await goToCart(page, t);
      t.step('Select Checkout');
      await page.locator($('checkout')).click();
      await page.locator($('firstName')).waitFor();
      t.step('Select Continue with all fields empty');
      await page.locator($('continue')).click();
      const message = await errorText(page);
      const stayed = (await page.locator($('firstName')).count()) > 0;
      t.check('Empty required fields show a message and block continuing', Boolean(message) && stayed, `Message: "${message}".`);
      const zip = /(?:zip|postal)(?: code)?\s*:\s*([^;\n]+)/i.exec(t.testData)?.[1]?.trim();
      if (zip) {
        t.step(`Fill first and last name, enter the postal code "${zip}" from the test data, and continue`);
        await page.locator($('firstName')).fill('Test');
        await page.locator($('lastName')).fill('User');
        await page.locator($('postalCode')).fill(zip);
        await page.locator($('continue')).click();
        await page.waitForTimeout(800);
        const blocked = (await page.locator($('firstName')).count()) > 0;
        const msg = await errorText(page);
        t.check(`The invalid postal code "${zip}" is rejected`, blocked, blocked ? `Message: "${msg}".` : `Accepted: the checkout overview opened (${page.url()}).`);
      }
      const missing = ['full name', 'phone'].filter((field) => new RegExp(field, 'i').test(`${t.testData} ${t.testCase.description || ''}`));
      for (const field of missing) {
        t.note(`SauceDemo has no "${field}" field (it asks for first name, last name and postal code), so that part was not tested.`);
      }
    },
  },
];

/** Features found on the live site (shown in the UI as the compatibility summary). */
const features = [
  { name: 'Login with demo accounts, error messages, locked-out account', supported: true },
  { name: 'Logout, protected pages redirect guests to login', supported: true },
  { name: 'Product listing (6 products) and sorting by name or price', supported: true },
  { name: 'Product details page', supported: true },
  { name: 'Cart: add and remove products (quantity fixed at 1)', supported: true },
  { name: 'Checkout: first name, last name, postal code; overview with item total and tax; simulated order completion', supported: true },
  { name: 'Registration', supported: false },
  { name: 'Product search and filters', supported: false },
  { name: 'Changing quantities', supported: false },
  { name: 'Payment form (payment information is a fixed demo value)', supported: false },
  { name: 'Order history', supported: false },
  { name: 'Session timeout and lockout after failed logins', supported: false },
];

/** Test cases about these features are blocked as not applicable (title, or module unless module: false). */
const unsupported = [
  { pattern: /\b(registration|register|sign[- ]?up|create (an )?account)\b/, reason: 'there is no registration; only fixed demo accounts exist.' },
  { pattern: /consecutive failed|too many (login )?attempts|account lockout|lockout after/, reason: 'accounts are not locked after failed logins (only the pre-locked demo account locked_out_user exists).' },
  { pattern: /\bsearch/, reason: 'there is no product search.' },
  { pattern: /out[- ]of[- ]stock/, reason: 'all products are always available; there is no stock status.' },
  { pattern: /\bfilter(ing|s|ed)?\b/, module: false, reason: 'products cannot be filtered by category or price (only sorted).' },
  { pattern: /maximum quantity|quantity limit|update (product )?quantity|quantity (update|input|field)|invalid quantity/, reason: 'cart quantities are fixed at 1 and cannot be changed.' },
  { pattern: /payment|credit card|card number|luhn|cvv|expiry/, reason: 'there is no payment form; payment information is a fixed demo value.' },
  { pattern: /order history|orders page|my orders|past orders/, reason: 'there is no order history.' },
  { pattern: /session (timeout|expir)|inactivity|idle/, reason: 'there is no inactivity timeout to verify.' },
];

export default {
  id: 'saucedemo',
  name: 'SauceDemo',
  browser: 'chromium',
  /** Signs in with the published demo accounts itself: project login settings are not used. */
  ownsSignIn: true,
  /** Only https://www.saucedemo.com (and the bare domain). */
  matchesUrl(url) {
    try {
      const { protocol, hostname } = new URL(url);
      return protocol === 'https:' && (hostname === 'www.saucedemo.com' || hostname === 'saucedemo.com');
    } catch {
      return false;
    }
  },
  /** The browser may only contact the target origin; everything else is blocked. */
  origin: (url) => new URL(url).origin,
  scenarios,
  unsupported,
  features,
};
