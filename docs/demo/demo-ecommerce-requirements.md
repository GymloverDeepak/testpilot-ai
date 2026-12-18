# Demo E-Commerce Website — Requirements Specification

Project: Demo E-Commerce Website Testing
Type: Web Application
Purpose: demonstration requirements for TestPilot AI test case generation.

The application is an online store where customers register, sign in, browse and
search products, manage a shopping cart, check out with a shipping address and a
payment card, and review their orders.

## REQ-01 User Registration
- A visitor can open the Registration page from the header "Sign up" link.
- Fields: First name, Last name, Email, Password, Confirm password. All are required.
- First name and Last name: 2 to 50 characters, letters, spaces, hyphens and apostrophes only.
- Email must be a valid email address and must not already be registered; a duplicate email shows "An account with this email already exists."
- Password: 8 to 64 characters with at least one uppercase letter, one lowercase letter and one digit.
- Confirm password must match Password; otherwise "Passwords do not match." is shown.
- Each invalid field shows an inline error message and the form is not submitted.
- On success the account is created, the user is signed in and the Homepage opens with "Welcome, <first name>".

## REQ-02 User Login and Logout
- The Login page has Email and Password fields and a "Sign in" button. Both fields are required.
- Valid credentials sign the user in and open the Homepage showing the user's first name in the header.
- Invalid credentials show "Email or password is incorrect." without revealing which field is wrong.
- After 5 consecutive failed attempts the account is locked for 15 minutes and the message "Too many attempts. Try again later." is shown.
- The password field masks input.
- "Logout" in the header menu ends the session and returns the user to the Login page.
- After logout, using the browser Back button must not show pages that require sign-in.

## REQ-03 Homepage Navigation
- The header contains the store logo, links to Home, Products, Cart (with item count badge) and Orders, and the account menu.
- Selecting the logo always returns to the Homepage.
- The Homepage shows featured products and category links.
- Every navigation link opens the correct page; unknown addresses show a "Page not found" page with a link to the Homepage.
- The layout adapts to mobile widths with a menu button that opens the navigation.

## REQ-04 Product Listing
- The Products page lists products as cards with image, name, price and an "Add to cart" button.
- 12 products are shown per page with pagination controls (Previous, page numbers, Next).
- Prices are shown in USD with two decimals (for example $29.99).
- Out-of-stock products show an "Out of stock" label and their "Add to cart" button is disabled.

## REQ-05 Product Search
- A search box in the header accepts 1 to 100 characters.
- Search matches product names and descriptions, case-insensitively.
- Results show the number of matches, for example "3 results for 'backpack'".
- A search with no matches shows "No products found" and a link back to all products.
- An empty search does not submit. Leading and trailing spaces are ignored.
- Special characters and script-like input are treated as plain text and never executed or rendered as HTML.

## REQ-06 Product Filtering and Sorting
- Products can be filtered by category and by price range (minimum and maximum, 0 to 10000).
- A minimum price greater than the maximum shows "Minimum price cannot exceed maximum price."
- Sorting options: Name (A to Z), Name (Z to A), Price (low to high), Price (high to low).
- Filters and sorting can be combined and are kept when moving between result pages.
- "Clear filters" restores the full product list.

## REQ-07 Product Details
- Selecting a product opens its details page with name, images, description, price, stock status and a quantity selector.
- The quantity selector allows 1 to 10 items; the default is 1.
- "Add to cart" adds the selected quantity.
- "Back to products" returns to the listing with the previous filters and sorting.
- An unknown product address shows "Product not found".

## REQ-08 Add to Cart
- "Add to cart" adds the product and updates the cart badge count immediately.
- Adding a product already in the cart increases its quantity instead of adding a new line.
- The quantity of one product in the cart cannot exceed 10; a message "Maximum quantity is 10" is shown.
- The cart is kept when the user navigates between pages and after signing out and in again.

## REQ-09 Remove from Cart
- Each cart line has a "Remove" button that removes the product and updates the subtotal and the badge count.
- Removing the last item shows "Your cart is empty" with a "Continue shopping" link.

## REQ-10 Update Product Quantity
- In the cart the quantity of each line can be changed between 1 and 10.
- Line totals, subtotal, tax and order total recalculate immediately after a change.
- Entering 0, a negative number, a decimal, letters or a value above 10 shows "Enter a quantity from 1 to 10." and keeps the previous quantity.

## REQ-11 Checkout
- "Checkout" in the cart is available only when the cart has at least one item and the user is signed in; guests are sent to the Login page first and returned to checkout afterwards.
- Checkout has three steps: Shipping address, Payment, Review order.
- The Review step shows items, quantities, subtotal, shipping cost, tax (8%) and total.
- Orders over $50.00 get free shipping; otherwise shipping is $5.99.
- "Place order" is disabled while the order is being submitted, so an order cannot be placed twice.
- "Cancel" returns to the cart without losing its contents.

## REQ-12 Shipping Address Validation
- Required fields: Full name, Address line 1, City, State, ZIP code, Phone. Address line 2 is optional.
- Full name: 2 to 100 characters.
- Address line 1: 5 to 100 characters.
- ZIP code: exactly 5 digits, or 5 digits followed by a hyphen and 4 digits.
- Phone: 10 digits; spaces, hyphens and parentheses are allowed.
- Invalid fields show inline messages and the user cannot continue to the Payment step.

## REQ-13 Payment Form Validation
- Fields: Name on card, Card number, Expiry date (MM/YY) and CVV. All are required.
- Card number: 16 digits, spaces allowed between groups, and must pass the Luhn check; otherwise "Enter a valid card number." is shown.
- Expiry date must be a valid month (01 to 12) and not in the past; otherwise "Card has expired." is shown.
- CVV: exactly 3 digits and masked on screen.
- The full card number is never shown again after entry; the Review step shows only the last 4 digits.
- A declined payment shows "Payment was declined. Try another card." and no order is created.

## REQ-14 Order Confirmation
- After a successful payment the Order confirmation page shows an order number, items, total, shipping address and estimated delivery date.
- The cart is emptied after the order is placed.
- Refreshing the confirmation page must not create a second order.
- A confirmation email is sent to the account email address.

## REQ-15 Order History
- The Orders page lists the signed-in user's orders, newest first, with order number, date, total and status (Processing, Shipped, Delivered, Cancelled).
- Selecting an order shows its details.
- A user can only see their own orders; opening another user's order address shows "Order not found".
- A user without orders sees "You have no orders yet."

## REQ-16 Session Management
- A session expires after 30 minutes of inactivity; the next action redirects to the Login page with "Your session has expired. Please sign in again."
- Pages that require sign-in (Checkout, Orders, Account) redirect guests to the Login page.
- Signing in from a second browser keeps both sessions valid; logging out ends only the current session.
- The session cookie is not readable by page scripts and is only sent over HTTPS.
