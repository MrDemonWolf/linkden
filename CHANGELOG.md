# Changelog

The Unreleased section lists changes that are not in a release yet. Each
versioned section lists the changes in that version.

- **What's new** describes behavior for site owners.
- **Technical** records implementation details for developers and self-hosters.

The version you run is at the bottom of the editor. This page follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### ✨ What's new

#### In short

- The editor has a new look and four areas: Page, Design, Inbox and Settings.
- On a wide screen, your profile can stay beside your blocks while visitors scroll.
- LinkDen no longer records visits or clicks.
- LinkDen tries to save a copy of its database every night, in your own Cloudflare account.
- Email can go through Resend, Brevo or Cloudflare.
- An update needs a few checks first. Read "Before you upgrade" below.

#### Before you upgrade

- **Export your database first.** The upgrade changes saved data and removes old
  social-icons blocks. If an image is hosted on another LinkDen site, add its
  link again afterwards. See the
  [migration history](https://mrdemonwolf.github.io/linkden/docs/self-hosting/cloudflare#migration-history).
- **Choose where the deploy tool keeps its records.** If you removed the
  `stateStore` lines from `packages/infra/alchemy.run.ts`, put the file back and
  set `LINKDEN_STATE_STORE=local` in `packages/infra/.env`. Your existing
  `packages/infra/.alchemy` folder is used as before. A deploy with neither this
  nor `ALCHEMY_STATE_TOKEN` stops. The steps are in
  [Update LinkDen](https://mrdemonwolf.github.io/linkden/docs/self-hosting/cloudflare#update-linkden).
- **On `workers.dev`, check your URLs.** Set `BETTER_AUTH_URL`,
  `NEXT_PUBLIC_SERVER_URL` and `CORS_ORIGIN` to your web address, the same as
  `NEXT_PUBLIC_SITE_URL`. Deploys that use the `linkden-api` address are refused.

#### What is different after it

- **Consent asks everyone once more.** The banner now offers Embedded media by
  default, and visitors who answered an older banner see it again. If you turn
  off Embedded media under Design → Branding → Visitor choices, the banner and
  the "Cookie settings" link are hidden and each embed waits for its own Load
  button. If you saved it as off before, turn it on to bring the banner back.
  Pages without a visible embed show neither the banner nor the link.
- **Dark mode looks different.** All themes now share one gray dark palette
  and keep their own primary and accent colors. To bring a tint back,
  choose Custom and set a background. That replaces your theme with Minimal and
  changes light mode too.
- **Ocean Blue and Sunset have new main colors,** so they are easier to tell
  apart from Classic and Crimson. A page that uses one of them changes color with
  this update. Graphite, Corporate Classic, Hacker Terminal and Hellfire are no
  longer offered. A page that uses one keeps it, with its light colors and its
  main and accent colors. Its dark mode gets the gray palette above, like every
  other theme.
- **Shared links have a preview image.** Sites that never chose one use the
  generated Minimal card. Change it under Design → Sharing.
- **LinkDen has a new look and a new mark.** The admin and sign-in pages use
  navy and blue in light mode and near-black with blue marks in dark mode, and the
  browser tab and app icons show a new wolf. The "Page not
  found", error and offline pages have their own wolf scenes. This new look
  does not touch your public page, and a logo or favicon you uploaded still
  replaces ours. Browsers and installed apps can show the old icon
  for a while.
- **Generated share images look different.** They redraw by themselves. Social
  networks keep their own copy, so links you already posted can show the old
  image until the network fetches your page again.
- **Image blocks show the whole picture.** Images with a fixed ratio used to be
  cropped. Choose "Crop to fill" on a block to crop it again.
- **Contact forms accept 100 messages per UTC day** across the whole site. Later
  messages that day are refused and logged, and the form asks visitors to try
  again later today or tomorrow. See the
  [contact form guide](https://mrdemonwolf.github.io/linkden/docs/guide/contact-form#daily-limit).
- **Cloudflare email now sends.** If you chose Cloudflare in an older version,
  which never sent, LinkDen now tries to send through it. Open Settings → Email
  and send a test email to check it.
- **Profile analytics are gone.** Your page no longer records views or clicks,
  and the dashboard is removed. Old records are deleted at 365 days.
- **Wallet passes are yours to share.** The public "Add to Wallet" button and
  `/api/wallet-pass` are removed. Download the signed pass from
  Settings → Wallet pass.

#### Public page

- Choose a sticky profile beside your blocks, or one vertical page. Phones
  always show one column.
- The contact form that opens over your page now looks like the privacy policy
  and QR code dialogs: it dims the page the same way and has the same thin edge.
  Its Close button lines up with the fields, also with large text. In every
  dialog the outline around Close is whole and in your page's colors, at every
  text size. With Windows high contrast on, the form's labels no longer show
  twice.
- The page follows the visitor's light or dark setting when you choose "system",
  including after they follow a link back from another page such as the 404.
- Browser tabs, search results and shared links use your profile name and bio
  until you set a title and description under Design → Sharing. With no name saved
  they use your account name. With no bio the description is "Links from Ada, all on one page.",
  with your name in place of Ada. Both used to be LinkDen's own text.
- Your page loads less code, so it is ready sooner, most of all on slow phones.
- The light and dark switch works as soon as the page shows.
- Visitors can read a written privacy policy without JavaScript.
- With no photo, your initials now come from the first and last word of your name.
- Share pictures keep the readable part of a bio that mixes scripts, such as
  "Designer 東京". Before, the whole bio was left out. Where a word can't be drawn,
  no stray slash, bullet, comma or empty brackets stay behind.
- Text on cards, muted panels and contact form fields stays readable when you
  choose a mid-gray or strong custom background color. A button text color that
  can't be read falls back to a readable one.
- The browser's own bar follows dark mode.
- Custom embeds saved long ago with a shortened address, such as
  `https:player.example.com/embed/1`, load their player again.
- A sign-in name and password saved inside a link or picture address are no
  longer shown to visitors or put in the contact card.
- Share images use the same fonts as your page. Vietnamese and Cyrillic names
  draw in one even bold weight. Long names and bios fit inside the image, and
  text stays readable on every theme. A very long bio can end with "…".
- Search engines and link previews get one canonical address for your page, even
  when a link to it has extra parameters.
- CAPTCHA now appears on the contact form, and contact forms that disappeared
  after an upgrade are back. Tapping a field no longer zooms the page on iPhones.
- Long messages in the contact form no longer scroll under the field's label.
- Link descriptions are shown in full instead of being cut off after one line.
- Share images no longer show a scrap of a name, such as one letter of a Greek
  name. They show the words they can draw whole, or your site address. A bio no
  longer starts with a stray full stop or dash when the words before it can't be
  drawn.
- The name under the home screen icon ends after a whole word where it can.
- A visitor who adds your page to their home screen gets your own icon, if you
  uploaded one. Before, it was LinkDen's.
- If your site has a server problem, someone who has visited before can still see
  the last good copy of your page instead of an error.
- A message that is too long for the contact form is kept and counted, so the visitor
  can shorten it. Before, the end of a pasted message was cut off without a word. Spaces
  and line breaks at the ends are not counted, because they are not sent.
- A share image is no longer kept under the wrong address. Before, if you changed your
  name or bio and then changed it back, links could show the wrong image for days.
- Dark social icons, such as LinkedIn in dark mode, switch to the text color when
  their brand color is too dim to see.
- Your page shows its content from the first moment. The blocks still rise into
  place, but they no longer fade in, so the text is readable at once. Speed tests
  such as Google's PageSpeed can now count your own content as soon as it shows.
  On a page with little text and no large picture, the privacy banner can still be
  the largest part. In our own test on a simulated phone, the performance score of
  a static sample page went from 93 to 100 out of 100. Your score depends on your
  page and where it is hosted.

#### Editor

- **A link to one card on a Design page opens the page at that card.** The link
  to the privacy policy card from Settings → Email, and the link to the contact
  card from a Contact card block, used to open Branding at the top.
- The admin has four areas: Page, Design, Inbox and Settings. Old links still
  redirect.
- The account button shows the photo saved in your profile. Without one, it shows
  the initials of your account name or your profile name, or a person icon. The
  editor no longer asks Gravatar for a photo. To use yours, open
  **Page → Profile**, upload the photo and save.
- With larger text set in the browser, the admin preview no longer drops below the
  form on medium-width windows. Show preview appears in the header and opens it in
  a sheet.
- When a block was changed in another tab, LinkDen asks which version to keep. It
  also says when your version replaces the whole list of links.
- If the block order was changed in another tab, a move made from the old list is
  refused instead of mixing the two.
- Save stays visible while you edit a block, and phones and tablets can preview
  an unsaved edit.
- Add block is a normal button beside the filters on tablets and computers. On
  phones it still fills the row.
- If a block can't be saved, the editor takes you to the first field to fix.
- An email address or phone number typed as a link is refused, and the message names
  the block to use instead.
- The message after you duplicate a block has Undo.
- The preview says when visitors won't see a block until it's finished.
- When your page has no room for more blocks, or sign-in links need email first,
  the message now says what to do.
- On touch screens, admin text areas fit at least three lines and grow as you
  type, up to a limit, then scroll.
- Edits survive uploads and slow saves. A saved block shows its new text in the
  list right away, and reopening it during a save opens that text. LinkDen asks before you lose unsaved
  changes, including when you sign out.
- The block editor waits for an image that is still uploading. It no longer saves or
  closes without it.
- Text expanders no longer lose a character in Profile and Social fields.
- Paste a full profile URL or an `@handle` into a social row. Bluesky needs the
  whole handle, such as `ada.bsky.social`, and Mastodon takes
  `@ada@mastodon.social`. A network is removed only by Remove in its menu.
- Crops upload on Safari and iOS, and undoing a delete restores the block's
  position.
- Reordering blocks by dragging or with the keyboard works again.
- Holding Enter on Delete no longer leaves the confirm dialog open for a block
  that is already gone.
- Group labels inside a card start on the same edge as their fields, and the
  list of networks to add lines up with its heading.
- The line at the bottom of the editor no longer jumps down the screen while a
  page loads. It shows once the page is there.
- A link's title is marked optional. The field says what visitors see when you
  leave it blank: "Visit" and the name of the site.
- On Social links, the name of a network that is turned off is gray, like other
  rows that are hidden from the page.
- Error messages end the same way everywhere: with a full stop, unless they end
  with an example, such as an address.
- On a phone, the error under a date you left half-typed in the block editor no
  longer hides behind the save buttons. The same goes for a mistake in a block's
  settings as JSON.

#### Design

- Light mode has a pale blue background with white cards and a navy sidebar. Dark
  mode is near-black with a hint of blue, so the blue of buttons, links and
  selected items stands out. Section titles and help text are slightly larger.
- LinkDen's new mark is two chain links that cross to make a wolf's face, drawn for
  LinkDen. It replaces a public-domain wolf silhouette.
- Start your privacy policy and terms from a template you can edit. The editor
  counts the parts you still have to finish and asks before you save them.
- A fifth share image template, Doorway, puts your photo or initials in an arch on
  your primary color. Choose it under Design → Sharing. Minimal is still used until
  you pick one. See the
  [design guide](https://mrdemonwolf.github.io/linkden/docs/guide/appearance#title-description-and-share-image).
- **The theme list is shorter.** There are eight themes (Classic, Minimal, Ocean
  Blue, Forest, Sunset, Crimson, Rose and Violet) and a Custom tile for your own
  colors. Rose is new: bright pink on a pale blush page. Blood Moon is now called
  Crimson and Abyssal is now called Violet. Only the names are new.
- Graphite, Corporate Classic, Hacker Terminal and Hellfire are no longer offered.
  A page that uses one keeps it until you pick another theme, and Undo brings
  the old theme back until you save.
- Your own colors are behind the Custom tile. It replaces your theme with
  Minimal and needs at least one color, so you can no longer change just one color
  of another theme. Custom colors you already saved stay, on top of the theme you
  had. If that theme is no longer offered, you can clear them and go back to it.
- A button in a color that is hard to see against your page, a card or a muted
  panel gets a thin edge. Its color stays yours.
- Custom theme colors apply in dark mode too. An empty color uses the theme's,
  and picking a theme clears your own colors. Saved colors stay until you clear
  them.
- The custom CSS editor starts collapsed when empty. It is readable in light
  mode, and comments, property names and at-rules stand out more.
- Custom CSS keeps media ranges such as `@media (width < 600px)` and escaped
  characters such as `content: "\201C"` when you save. Before, saving could cut
  parts of these rules out.
- The design preview now shows custom CSS written for `.ld-page`.
- The crop step for a banner image now shows about the shape visitors see, a wide
  strip instead of a 16:9 picture. Banners you already saved keep working.
- You can choose a picture up to 50 MB, under 8,000 pixels wide and high. LinkDen
  crops and shrinks it in your browser before the upload. Before, a photo over 5 MB
  was refused.
- A share image you upload is saved as a JPEG, so chats load it faster. See-through
  parts turn white. Images you uploaded before stay as they are.
- Design → Banner tells you when the banner is on but has nothing to show, and
  how to fix it. Its preview opens in your default color mode.
- Color mode for new visitors shows System until you choose one, which is what your page
  already uses. It used to show Light, so choosing Light saved nothing.
- The favicon preview is square, so its corners are no longer cut off.

#### Settings and inbox

- **Choose who sends your email: Resend, Brevo or Cloudflare.** Settings → Email
  has a tile for each service, with its own setup steps. Resend and Brevo need a
  key. Cloudflare needs none, because LinkDen already runs there: add your domain
  in Cloudflare and set a from address. "Send a test email" sends one to your
  sign-in address and says what to check if it fails. LinkDen's log of a failed
  email holds a status or a short fixed code, never free text from the service. If you
  use Resend today, nothing changes. Brevo tracks opens and can change links to count clicks.
  Cloudflare's email service is in beta and needs a domain that uses Cloudflare
  DNS. When you go from another service back to Resend, paste your Resend key
  again. A link to the setup guide stays on the page once a service is set up. If
  you have a privacy policy and switch services, change the service's name in it
  yourself.
- **Your database is copied every day inside your own Cloudflare account.**
  LinkDen saves it to your private backup bucket and keeps each copy for about 30
  days. Settings → Data shows the last copy and warns you if one fails or isn't
  made. Above about 12 MB of content no copy is made, and on Workers Free it may be
  cut off. Settings tells you. You don't need GitHub or a key for this. The copies
  hold your saved keys and messages, so keep the bucket private. Images aren't in
  them.
- **Delete page content also deletes saved copies of your page.** With static
  publishing, the saved copies publishing no longer needs now go too. LinkDen keeps
  the last version it checked and found live, any version being recovered, and any
  unfinished version that started publishing no more than a day ago. The dialog
  lists what goes and what stays.
- **Reset LinkDen now asks for your current password,** so somebody at an unlocked
  computer can't delete your account and take over the site. After a reset, setup
  starts clean and shows nothing of the deleted page.
- The activity log now records when you save your contact card, set a new password,
  change your sign-in email, or turn two-factor sign-in on or off. It doesn't hold
  the card's details, the password or the address.
- **Reply to a contact alert from your mail app.** Reply now writes to the visitor.
- A name, bio or other text setting that holds only spaces is saved as empty, so
  your page shows its fallback instead of a blank.
- **Move from Linktree, Beacons or Stan Store.** Copy your links there and paste
  them under Settings → Data. You check, change or remove each link before
  anything is added. A title is optional: without one, visitors see "Visit" and
  the site's address, such as "Visit example.com". Go back to the text and your list is as you left it, unless
  you change the text. The import marks a title without an address and tells you
  which addresses you already have or pasted more than once. Links that can't be
  used are left out and say why. You can fix them after the import too, until you
  leave Settings → Data. LinkDen asks those services for nothing.
- **Take your links with you.** Under Settings → Data, Copy links gives you plain
  text and Download CSV gives you a file for a spreadsheet. Both hold the links
  that are on and not drafts, by today's schedule. If you use static publishing,
  that includes saved changes you have not published yet.
- One save bar saves everything on Design → Branding, including the contact card.
- Wallet signing keys are checked when you upload them. "Ready" means they can
  sign a pass. A saved key or ID that can't be used says why at its own field.
- The Wallet preview fills an empty Primary or Secondary section with your
  account name or sign-in email, as the signed pass does, and outlines the whole
  section you are editing.
- Inbox loads older messages page by page, has a Select mode for bulk actions,
  and keeps your filters after a reload. Dates use your timezone.
- Messages stay in your Inbox when the email notification fails. Choose Inbox,
  email or both under Settings → Email.
- The email about a new message has the new colors and darker small text. Long
  addresses and links wrap.
- On Wallet pass, the Icon and Thumbnail pictures are square with small corners,
  not round.

#### Sign-in and setup

- The whole site runs on `workers.dev`, so a custom domain is optional. A new
  site opens the setup wizard, and the first person to create an account owns
  the site, even if they stop before the last step. Do it right after you deploy.
- Two-factor sign-in works, with backup codes and trusted devices. Five wrong
  codes in a row lock two-factor sign-in for an hour. If you lose your phone and
  your codes, set a new password and turn two-factor sign-in off from a terminal:
  `bun run reset:password -- --email you@example.com --remote --db your-database-name --disable-2fa`.
  The [security guide](https://mrdemonwolf.github.io/linkden/docs/guide/security#account-recovery)
  has the steps.
- A short server problem shows Retry instead of signing you out.
- Too many sign-in attempts now says to wait a minute instead of calling your
  password wrong. If the server fails during sign-in or setup, the message gives
  its reason and points to the logs.
- Resetting your password signs out every device. Changing your email needs a
  link from the old address and then the new one.
- **Signing out other devices is immediate.** A signed-out device stops working at
  once. Before, it could still read editor pages for up to a minute. Changing your
  password always signs out your other devices.

#### Website and documentation

- **The guide covers all three email services.** It has setup steps for Resend,
  Brevo and Cloudflare, a part on switching between them, and a table that
  explains each answer of the test email. The privacy policy page says what is
  known about where each service keeps your visitors' messages, and for how long.
- The LinkDen home page is rebuilt. You can try all eight themes on a sample page in
  light and dark, and see what you need to host it, four setup steps and common
  questions.
- A link to a documentation page now shows that page's own title, description and
  image.
- The website has its own "Page not found" page, and a "Skip to main content" link
  for keyboard users.
- In the documentation the copy button no longer covers the code, wide tables
  stack on phones, and the previous and next cards line up with the text.
- Both setup guides have steps for Windows, and the blocks guide explains how to
  schedule a block.
- Text in the documentation hardly moves any more when the code font arrives.

#### Publishing

- Your page updates when you save, as before. New blocks stay drafts until you
  add them to your page.
- Static publishing is optional. It reports Published only after it has checked
  the live page.
- Publishing stops early with a clear reason when the page has custom CSS, a
  vCard has no contact details, or a contact form has no CAPTCHA or public
  contact address. This doesn't use one of your daily requests. The status reads
  Can't publish yet until you fix it, or Publishing while an earlier request runs.
  It also tells you if the last publication failed or never started.
- If the social image template you picked can't draw your name, publishing tells
  you instead of leaving the image out. If you never picked one, the image shows
  the part it can draw, or your site address.
- Deleting page content, or resetting LinkDen, while a publish is starting no longer
  lets the deleted page be published.
- LinkDen keeps up to 100 publication revisions. The
  [self-hosting guide](https://mrdemonwolf.github.io/linkden/docs/self-hosting/cloudflare#prune-publication-revisions)
  shows how to remove old ones.
- Static pages now send other sites your site address without the page path.
  YouTube's player needs it.

#### Accessibility

- Buttons, fields, checkboxes and switches have visible borders. Keyboard focus
  is easier to see, with one outline per control on the public page.
- Hidden blocks in the list, and Delete and Reset buttons under the pointer, keep
  readable text.
- Switches and "Forgot password?" have a 44px touch target, and notifications no
  longer cover the navigation on phones or the save bar on any screen. Beside a
  page preview they stay in their usual corner.
- On wide screens, notifications sit above the block editor's Save button instead
  of covering it.
- Closing the block editor beside the list returns keyboard focus to that block's
  Edit button.
- Deleting a block, or switching one on in the Hidden filter, moves keyboard
  focus to a neighbouring block, or to Add block when none is left. Adding
  drafts to your page keeps focus on that button.
- If adding a block fails, keyboard focus goes back to Add block instead of being
  lost.
- The wallet pass tabs show the whole keyboard focus outline.
- A field with an error still shows where the keyboard focus is.
- Tabbing through the block editor scrolls each field clear of the save button.
- Dialogs and the phone block editor fit short screens. The delete and reset
  dialogs keep their title and buttons in view.
- Screen readers hear where a block's "Hidden" link goes at every screen width.
- Moving banners stop under reduced motion and have a pause button.
- Switching between light and dark no longer fades under reduced motion.
- The editor's "Skip to main content" link is easy to see on the sidebar. With
  Windows High Contrast, focus on a button inside a field has a thicker outline.
- A press on the frame of a field with a button inside, such as a password,
  lands in the field.
- On phones, headings and links in the documentation have a 44px touch area.
- In the documentation, the token tables of the design guide can be reached and
  scrolled with the keyboard, and the GitHub button says that it opens a new tab.
- The close button of a dialog sits on the line of its title and ends where the
  content ends. The icon picker's sheet is no taller than its icons need. In
  the documentation's menu, the GitHub mark starts where the text above it
  starts.
- The code field in the two-factor setup is empty, like the one at sign-in. It
  showed 123456 as an example, which looked like a code that was already typed.
  The step says that the code has 6 digits.
- The Wallet pass preview has larger labels.
- In the design guide, no picture is shown larger than it was taken, three
  pictures side by side become two on a tablet so their captions stay readable,
  and the rows of a picture grid are spaced apart. On the landing page the
  Wallet pass has clean corners in dark mode.
- Small faults found by looking at every picture of the design guide are fixed.
  Replace, Crop and Remove under a photo are evenly spaced, and a lone Upload
  button is centred. The arrow at the end of a link on your page is easier to
  see on every theme, and the title label of a picture link has a thin edge, so
  it stands out on a dark page. The contact form's checkbox sits on the middle
  of its first line. In the folded sidebar the Inbox count no longer touches its
  icon, and the open message in the Inbox list keeps its circle of initials. On
  a phone the account picture ends where the cards end. "View page" buttons have
  their arrow before the words everywhere. The selected Card style keeps its
  frame, and white theme and share image samples have a thin edge. The
  organization on the Wallet pass preview is drawn as on the pass, not as a
  label. Button labels sit in the middle of their button in Chrome, where they
  stood 1px high. The current Wallet tab's line covers the line under the tabs.
- The editor's sidebar is a named region for screen readers, so the site name
  and the account menu are inside one.
- In the documentation, search keeps what you type while it loads, with the
  caret where you left it. The first letters were lost, and Space could close
  it. The breadcrumb, the links to the previous and next page and the "On this
  page" list are named regions for screen readers.
- In Firefox, erasing one part of a saved date or time no longer empties the
  whole field: a block's schedule and the Wallet's date could be saved without
  their date. In Safari, "Clear" now also clears a date that is only half typed.
  One press on "Clear schedule" or on the "Advanced" heading is enough while a
  half-typed date shows its error.
- Everywhere in the editor and on the sign-in page, a button, switch, list or
  menu under a field with a mistake in it works at the first press or tap. The
  error used to appear in the middle of the press and move the control away, so
  you had to press twice, and a list opened and closed again.
- A slow press on a long list, such as Time zone, no longer moves the page and
  picks an option you never chose.
- When you remove a link from a contact card, the error of a wrong link stays with
  that link.
- "Undo my changes to these settings" wraps with very large text on a phone.
- A half-typed Birthday on the contact card is no longer saved as no birthday,
  in any browser: Save asks for the whole date. In Firefox, the field keeps its
  other parts while you retype one. A year such as 0090 or 12345 is refused
  with "Enter a year with four digits." A saved birthday that is no date, such
  as 12.05.1990 from another tool, is no longer cleared when you only click
  into the field and out again.
- In Firefox and Safari, the calendar button of a date field opens the calendar
  when the field sits just above the save bar: the page jumped under the press
  and nothing opened.
- The size in an upload hint, such as "480 × 150", stays on one line.
- In Firefox, the focus ring on filled buttons such as "Sign in" and "Save
  changes" can be seen: it had the color of the button's text. An empty color
  field shows the dashed empty box, not a white square. In Safari, a date field
  shows its focus ring.
- In Safari, a field you reach with Tab is no longer left behind the save bar,
  and focus goes back to the button you pressed after the "Add" dialog on Social
  links and after "Leave without saving?". An empty date field reads as empty:
  Safari shows today's date as a stand-in, which looked like a chosen date in
  dark mode. It now has the placeholder color in every browser.
- In Safari on iPhone, the browser's own top and bottom bars now take your
  page's background color. Before, a page with a tinted theme or a background
  of your own had a gray band above it, and the gray showed again when you
  pulled the page past its end. While the privacy banner is open, the bottom
  bar takes the banner's color. On the 404, error and offline pages the bars
  match the picture's sky and the ground below it.
- In dark mode, the menu row under the pointer has a thin outline, so you can see
  which one you are about to press. Selected text stands out from dialogs and
  menus as clearly as from the page.
- When your main color is hard to see, screen readers now read the advice about
  it together with the field.
- With very large text, the heading above the page preview stays on one line, and
  its buttons move under it together. In a short window the words under the
  preview are no longer cut off: the preview gets smaller first, and then that
  part scrolls.

#### Security and dependencies

- Asking for a sign-in link gives the same answer for every address. Magic links
  need working email and can't be used with two-factor.
- While four password reset links still work, LinkDen sends no new one. The same goes for
  sign-in links. This slows down anyone who tries to flood your mailbox. If
  no new email comes, use the newest one you have.
- Framework, editor, styling and icon libraries are on newer releases. Animated
  banners may look slightly different.
- The editor no longer sets off a security warning in the browser's console on
  every page. Nothing was at risk: a library asked the browser for something
  LinkDen's own security rules refuse, and the browser wrote that down. Now it
  does not ask.

### 🔧 Technical

#### Added

- Email services: `createEmailService(resolveEmailTransport(settings), env.EMAIL)`
  sends through Resend or Brevo with plain `fetch` calls, or through Cloudflare
  Email Sending with the API Worker's new `send_email` binding `EMAIL`
  (`packages/email/src/service.ts`, `packages/email/src/transport.ts`,
  `packages/infra/alchemy.run.ts`, `apps/server/wrangler.jsonc`).
  `createResendEmailService` is gone and `EmailSendError` carries the HTTP status
  or Cloudflare's code. New secret setting `brevo_api_key`, and `brevo` as an
  `email_provider` (`packages/validators/src/settings-registry.ts`). Each service
  reads only its own key. No new dependency and no migration. Not proven yet: a
  deploy with this binding to a Cloudflare account that never set up email.
- `settings.sendTestEmail` (protected, no input, `RL_STRICT`) sends one email to
  the signed-in account's address and answers `sent`, `failed` or `notSetUp`
  with a fixed sentence per service and status or code
  (`packages/api/src/utils/test-email.ts`). `settings.update` and
  `settings.updateBulk` refuse a switch to a service whose key (Cloudflare has
  none) or from address is missing (`assertEmailSwitchAllowed`,
  `packages/api/src/utils/settings.ts`). A save that sets `email_provider` to Resend
  must bring its `email_api_key`, also when Resend is saved already, because the
  stored one can be an older service's. The check reads nothing, so two saves at
  the same moment can't get past it. `settings.update` alone can't set Resend.
- The reason of a failed email holds a status and a machine code at most (Resend's
  `name`, Brevo's `code`, Cloudflare's `code`), never a service's `message` or
  status text. Brevo's codes that are plain words pass only from an exact list.
  LinkDen uses an error answer only up to 500 bytes and stops reading a longer
  one (`packages/email/src/service.ts`).
- Settings → Email has a service choice with fields, steps and checks per
  service (`apps/web/src/app/admin/settings/email/`). One table,
  `email-services.ts`, holds the words, links and key checks for the page and
  the privacy policy template, whose email line is now one blank with the three
  services. Saved policies do not change.
- The API Worker's daily cron writes a SQL dump of D1 to R2 through the new
  `BACKUPS_BUCKET` binding (`packages/db/src/database-dump.ts`,
  `apps/server/src/lib/nightly-copy.ts`), read in one transaction, and
  `backup.nightlyStatus` reports it. New `CF_VERSION_METADATA` binding.
  `backup-db.yml` has no schedule any more, writes `d1/manual-<date>.sql` and is a
  manual fallback for one release. No migration.
- `OwnerAvatar` and the `--avatar-*` tokens.
- `scripts/public-page-js.ts` counts the JavaScript a visitor downloads for `/`.
  CI fails above 180,000 bytes gzip, or when a part that should load later is in
  the first download. It also fails when the stylesheet is above 33,000 bytes gzip.
- `wallet.getSigningStatus` returns `problem`, the reason a configured signing item
  can't be used.
- Opt-in static publisher (`apps/public`): reuses the public components, fonts
  and OG templates, bundles approved media and emits security artifacts.
  Publishing is serialized from a frozen source, rolls back to the last good
  release and recovers interrupted jobs. Legacy serving stays the default;
  split mode adds the private admin/service-binding boundary and an optional
  exact public contact action.
- Migrations `0012`–`0015` add the contact quota and publication tables.
  Released `0000`–`0010` filenames and snapshots are unchanged. Upgrade tests
  run the installed migration runner on a fresh database and on stores migrated
  through `0010`, `0011` and a frozen-publication `0014`. A test refuses a new
  migration that drops or renames a table or column, or deletes rows.
- Publication preflight refuses custom CSS, an empty vCard, and a contact form
  without CAPTCHA (or, in split mode, without a public contact address) before a
  request is queued. It returns `PRECONDITION_FAILED` with the reason, and
  `publication.status` sets `contentBlocked`. `content_*` codes are stored only
  for failures found during the build.
- `resolveOgImageSettings` and `resolvePageMetadata` give the live page, the
  static build and the Design → Sharing preview the same title, description and
  image.
- The live page (`/`) emits a canonical link, `og:url` and `og:type=website` from
  the configured site URL, as the static build already did.
- Image blocks: `fit` (`contain` by default, `cover` to crop).
- Docs site: design-system section, Notebook layout and a static search
  index that respects the GitHub Pages base path.
- Brand masters in `packages/ui/brand/` (eleven SVGs). `scripts/brand-icons.ts`
  makes every web and docs icon and the paths `BrandMark` draws
  (`packages/ui/src/brand-mark.generated.ts`). The output is committed, and
  `brand-icons.test.ts` fails when a master changes without a new run. Both web
  manifests list maskable and monochrome icons. In the web app, `publicManifest`
  lists `branding_favicon_url` as the only icon when it is set (256x256, no type).
- `doorway` in `OG_TEMPLATE_IDS`. Share images use the static TrueType files in
  `apps/web/public/og-fonts`: `/og` reads them through the Worker's `ASSETS`
  binding (from disk in development) and the static publisher reads them from
  disk. If they can't load, `/og` uses the bundled Geist face and sends
  the image uncached.
- `BrandPage` (`apps/web/src/components/brand-page.tsx`) frames the 404, root error
  and `/offline` pages with the admin palette and fonts.
- `.env.example` lists `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`,
  commented out.
- Docs site: a canonical link, Open Graph and Twitter tags and breadcrumb data on
  each page, `SoftwareApplication` data on the home page, and `sitemap.xml`. The
  docs build draws a 1200x630 share image for the home page and every docs page
  (`apps/docs/scripts/share-cards`) and fails if a page has none.
- `scripts/design-screenshots/build-themes.ts` and `shoot-themes.ts` regenerate
  the landing page's 16 theme images with no server and no network.
- Better Auth `twoFactor` plugin (issuer "LinkDen") with the `two_factor`
  table (encrypted secret + backup codes, FK → `user` ON DELETE CASCADE).
  Migration `0008_two_factor` adds it and drops the unused
  `user.two_factor_secret` / `two_factor_backup_codes` columns.
  `two_factor_enabled` turns on only after the first TOTP code verifies.
- Migration `0009_auth_and_block_data_fixes` (data only): backfills
  `user.email_verified = 1` and converts `form` / `contact_form` blocks to
  `connect`. Migration `0010_drop_social_icons_blocks` removes retired
  `social_icons` block rows. Migration `0011_relative_image_paths` (data
  only) rewrites absolute upload URLs in image settings and block
  `thumbnail`/`src` to origin-relative `/api/images/…` paths; it matches
  any host whose URL contains `/api/images/`.
- `createAuthOptions(deps)` in `packages/auth/src/auth-options.ts`: the
  env-free Better Auth factory; `index.ts` only wires env, D1, the email
  service and secret validation, and tests build instances from the same factory.
- `RL_SIGNIN` rate limit (30/60s, namespace 1006 prod / 2006 non-prod)
  with constant keys `global:sign-in` / `global:two-factor` /
  `global:password-reset`, so the single admin can't be brute-forced by
  rotating addresses.
- `components/public/captcha-widget.tsx` (Turnstile, reCAPTCHA v2,
  hCaptcha) sending `captchaToken` with action `contact`; `getPage`
  exposes `captchaProvider` + `captchaSiteKey` only.
- `forms.count({ isRead?, blockId? })`; `forms.list` takes
  `limit`/`offset`. `submitContact` gains a `website` honeypot and an
  optional `whereMet`. Legacy `trackView` / `trackClick` payloads stay
  bounded but the procedures reject collection. `version.checkUpdate`
  takes `{ force?: boolean }`.
- `resolvePublicVcard()` (`packages/api/src/routers/vcard.ts`): single
  source for `GET /api/vcard` (`?block=<id>`, else the first live vCard
  block, else `vcard_data`).
- Settings registry: opaque keys can declare `validate` (vcard_data,
  consent_categories, wallet field/location JSON, relevant date, signing
  material); new `site_language` key (Design → Sharing) drives `<html lang>`.
- `@linkden/validators/consent`, `MAX_BLOCKS = 500`
  (`@linkden/validators/blocks`), `@linkden/db/settings-read`
  (`readSettings`, `AnySqliteDb`).
- Backup export adds top-level `notes` and an `images` list of
  referenced keys (images themselves are still not in backups).
- Web: `lib/admin-routes.ts`, `lib/theme-colors.ts`, `lib/custom-css.ts`,
  `lib/contact-form.ts`, `lib/block-icons.ts`;
  `components/admin/analytics/admin-time-zone.ts`;
  `components/admin/social/social-url.ts`;
  `components/admin/connections/mailto.ts`; `SecretInput`;
  `mutationErrorMessage`; `--input-border` token
  (`border-input-border`); `unsavedEditSnapshot()`;
  `prefersReducedMotion()`.
- `.github/workflows/release.yml`: a `version.json` change on `main`
  tags `vX.Y.Z` and publishes a GitHub release, so
  `version.checkUpdate` has something to compare against.
- Deploy: preflight step naming missing secrets/vars, a D1 Time Travel
  restore-point bookmark in every job summary, and a web smoke probe.
- Single-origin `workers.dev` deploys: the web Worker's filesystem API
  bridge (`app/api/[[...path]]`, `app/trpc/[[...path]]` →
  `apps/web/src/lib/api-proxy.ts`) forwards `/api/*` and `/trpc/*` to the
  API Worker over the `API` service binding at the fixed
  `https://api.internal` origin. It strips hop-by-hop, forwarding and
  `cf-*` headers (keeping `cf-connecting-ip` only from a trusted edge),
  rejects encoded slashes, unknown methods and proxy loops, and marks
  responses `private, no-store`, except successful `GET`/`HEAD`
  `/api/images/*` reads, which keep the API's immutable `Cache-Control` and
  `ETag`. With `SITE_DOMAIN`, zone Routes still reach the API directly. No
  custom web Worker entrypoint is used.
- Tests: Worker-entry route tests (`apps/server/src/__tests__/routes.test.ts`),
  router integration tests in `packages/api/src/routers/__tests__/`, and
  per-glob coverage floors for routers, the tRPC middleware,
  auth-options/dev-login, `apps/web` `proxy.ts` + `lib/**`, the editor's logic
  files (hooks, block editor and Inbox), `packages/infra/deploy-config.ts` and
  `scripts/lib/reset-sql.ts`.
  `PW_API_URL` overrides the API origin for the e2e `getPage` check.
- `.github/dependabot.yml`: weekly grouped update pull requests for Bun packages
  (three-day cooldown; majors of the deliberately pinned packages are ignored)
  and for GitHub Actions. It takes effect on the default branch.

- `backup.importLinks`, a protected mutation for the paste import under
  Settings → Data: up to 500 `{ title, url }` rows, checked with `httpUrlSchema`
  and `webAddressProblem`. One bad row refuses the whole call. It writes one
  batch with the block cap guard and logs source `paste`, and shares
  `addedBlocks` with `backup.importLinkStack` for the page limit and positions.
  `link-list.ts` reads pasted text and writes the text and CSV lists. The text
  round trip is tested, and CSV cells are always quoted and get the OWASP prefix
  for formula characters. The review keeps its rows while the text is unchanged,
  characters nobody sees are dropped from pasted text, and the size limit follows
  the block limits. In the text LinkDen writes, a saved address keeps such a
  character percent-encoded, so it stays the same address; one at the length
  limit is then too long to paste back.
  An address followed by text with no comma, dash, `|` or tab between them is one
  address with a space, which its row refuses. One comma at the end of a line is
  not part of the address; an address that really ends in one is written with
  `%2C`, and `sameAddressKey` reads a last `,`, `%2C` and `%2c` as one address.
  A list with each address above its title is judged once, when the text is
  read: `readRows` marks only the rows read with an address. A row keeps the
  mark until its title is typed or an import leaves the row out, and it counts
  for the warning only while it has an address. The Title field is optional, and
  its placeholder is what `link-block.tsx` draws for a blank title ("Visit" and
  the host), or nothing when the address can't be used. The field has
  `truncate`, so a placeholder that doesn't fit ends in an ellipsis.
  The Import button is described by the counts and by that warning, and the done
  step goes back to the rows that were left out. Nothing is fetched from another
  service, by the server or the browser.
- `themePresets` holds the eight offered themes. The four retired palettes are
  in `packages/ui/src/legacy-themes.ts`. `findThemePreset(id)` looks in both
  lists and replaces every direct lookup, and `THEME_PRESET_NAMES` still accepts
  the retired ids. No migration and no new setting. Custom has no saved id:
  `isCustomTheme` is true when the tile was pressed or any `custom_*` color is
  set. Design → Theme keeps one Undo step per pick that cleared something. A
  typed color drops every step except one that leads back to a retired theme.
- New palette name `primaryEdge` (`--pt-primaryEdge`): a 1px border on buttons
  filled with primary, in the quiet text color where the fill has under 3:1 on
  the page, card or muted panel. Link blocks have a new variable,
  `--ld-card-edge-hover`, for the edge under the pointer. `--ld-primary` stays
  the theme's main color on every link, so custom CSS that reads it is
  unchanged. The theme contrast test checks every offered and retired theme in
  both modes, and primary on the muted panel at 3:1.

#### Changed

- Email: requests to Resend carry a `User-Agent` header, which its docs
  require. Spaces around a pasted key are removed at the save, also for the
  CAPTCHA secret and the MapKit token
  (`packages/api/src/utils/sanitize-setting.ts`). A "replace" import keeps the
  email service when the file names none
  (`packages/api/src/routers/backup.ts`). `/api/health` reports email as
  `configured` only when the chosen service's key (Cloudflare has none) and a
  from address are saved (`apps/server/src/lib/health.ts`); a site
  with a key but no from address now says `missing`. The sign-in settings and
  the Inbox use the same rule.
- The GDPR and ISO 27001 documents list Brevo and Cloudflare Email Sending as
  processors and suppliers (`docs/gdpr-audit.md`,
  `docs/iso27001-gap-analysis.md`).
- Docs search: the exported index leaves out the word list Orama builds for
  page addresses (`page_id`), which search never reads, so the index stays
  under its 300,000 byte limit with the new guide text
  (`apps/docs/src/lib/search-index.ts`). In the order of results, a title that
  holds the first word of a search counts with each heading under it, and a
  page whose headings together hold every word comes before a page that only
  mentions them; Troubleshooting and the API reference, which are lists of
  separate topics, are left out of that rule
  (`apps/docs/src/lib/search-rank.ts`).
- The live page's first JavaScript download fell from 337,500 to about 159,800 bytes
  gzip, and the static page's from 192,924 to about 105,700, both measured on local
  builds (the total moves by a few bytes between builds). The privacy banner,
  share menu, contact form, animated banner and error page load when needed. Block
  icons come from a generated table instead of `lucide-react/dynamic`.
- `danger.deleteAllContent` removes unreferenced `publication_revision` rows in its
  existing batch. `requestPublication` stores a version only while the publishing
  generation it read is unchanged, and a new `publication_state` row starts at a
  random generation. No migration.
- `danger.deleteAllContent` and `danger.resetEverything` check in the same batch that
  the account that sent the request still exists, so a delayed request can't wipe a
  site set up after a reset. The delete writes its audit entry after it succeeds. The
  reset writes none, because it empties the log.
- `blocks.reorder` answers `CONFLICT` when a block no longer stands where the sender
  saw it. `settings.updateBulk` does the same when the spam protection service or
  site key changed, so a secret key is never stored beside another service.
- Session cookies are not cached any more. Magic-link and password-reset tokens are
  stored hashed, so a sign-in link sent just before the upgrade stops working.
- `initials` uses the first and last word that has a letter or number, on the page,
  share images and in the Inbox. A name with only symbols keeps its first emoji or
  flag whole.
- The page, its previews and the Wallet preview no longer use the account's own image
  (`user.image`), which no screen shows or changes.
- `public.getSetupStatus` sends only the legal text or link in use, and
  `public.getPage` only the fields the page draws.
- `sanitizeCss` removes only `<style>` and `<script>` tags instead of everything
  between `<` and `>`, and stores a non-ASCII hex escape as its character. ASCII hex
  escapes are still removed so they can't hide a blocked keyword.
- `bun reset:factory -- --remote` reads the database first and shows the email of its
  account before it asks for the name. A database that doesn't exist fails before
  the question.
- Admin tokens in `apps/web/src/index.css` use the brand palette. The sidebar is
  dark in both modes (navy in light, the darkest plane in dark) and remaps the
  shared text, border, primary and ring roles. In dark the five planes (sidebar,
  ground, card, inset fill, then dialogs, sheets and menus) are near-black with a
  hint of blue, each lighter than the one under it. The admin contrast test checks
  their order and every copy of a dark token typed by hand: the browser colors, the
  ground of the Add a network dialog, the den scenes and the emails' dark palette.
  Selected text in dark is white on `#397AB1` (4.6:1), and the highlight clears
  3:1 on every plane: the browsers' own highlight left quiet text under 4.5:1 and
  was itself 1.9:1 on a dialog.
  JetBrains Mono replaces Geist Mono in the web app and the docs. The admin
  contrast test covers more pairs, including error text, the sidebar, the switch
  thumb, tinted buttons, focus rings and the base palette.
- `/og` URLs carry a design version (`v`, `OG_DESIGN_VERSION`). A URL without it
  gets the existing 307 to the current one, so cached images are not reused.
- `/og` caches a card only when the asked address names the stored profile. Any
  other address gets the stored card with `private, no-store`.
- The `og_image` crop preset encodes JPEG instead of PNG.
- `resolvePageMetadata` falls back to "Links" and
  `Links from {name}, all on one page.`, or `Links, all on one page.` without a
  name. The root layout, the web manifest and static pages use it too. The
  manifest name falls back to the profile name, then "Links".
- The default browser color is `#0A1633` (was `#00ACED`), used only when a page has
  no known preset or custom primary color. Both manifests use the same navy.
- The docs palette uses the brand colors (`apps/docs/src/app/global.css`). In
  light mode the landing page's bands stay navy, in the rule whose selectors start
  with `html:not(.dark)`. In dark mode they take the site's near-black palette.
  The browser bar color follows the site's theme switch, not only the device.
- Turbo caches the docs export (`out/**`) and rebuilds it when the logo used on
  share cards changes.
- The contact email keeps its colors as constants in `contact-notification.tsx`,
  and a test requires 4.5:1 for all its text.
- Consent: `CONSENT_VERSION` is 3 and `functional` (Embedded media) defaults to
  on. With it off, no banner renders and embeds load one at a time on request.
  The banner and the footer link need at least one visible embed on the page.
- Theme presets share one gray dark base and override only their primary and
  accent.
- Static pages send `Referrer-Policy: strict-origin-when-cross-origin`
  (was `no-referrer`). Artifacts built with the old policy still verify.
- Each contact submission refused by the daily quota writes a log line with path
  `public.submitContact` and stage `quota`.
- The admin shell retries a failed session check before it redirects, so an API
  outage no longer looks like a signed-out session.
- **Rate limits apply per tRPC call.** A Hono `/trpc/*` middleware parses
  the batch like tRPC does and spends one token per `submitContact`
  (RL_AUTH) / `trackView` / `trackClick` (RL_PUBLIC) call; batches are
  capped at 20 (`maxBatchSize`) and oversize or undecodable batches get
  400. Limiter keys are the client IP with IPv6 collapsed to its /64.
  `/api/auth/two-factor/*` is limited (RL_AUTH + RL_SIGNIN) and the
  magic-link send path gets RL_STRICT, as does `/api/auth/change-password`
  (5 a minute per client IP). The server calls `RateLimit.limit()` directly.
- Better Auth's built-in limiter is explicitly enabled
  (`rateLimit: { enabled: true }`, in-memory per isolate; it was always
  off on Workers because `NODE_ENV` is never "production"): 3/10s for
  sign-in, change-email, change-password and `/two-factor/*`, 5/60s for
  magic link.
- Request logging: `hono/logger` replaced by a path-only line
  (`METHOD path status ms`, reset-password token redacted). `logError`
  (`apps/server/src/lib/log.ts`) strips Drizzle bound params. Workers
  invocation logs are off. `/api/health` logs the D1 error when degraded.
- Retention cron also prunes expired `verification` rows (reset,
  magic-link, 2FA challenge, trusted device) in the same batch, logs each
  failed step (path `scheduled`, step `prune` | `orphan-sweep`) and
  rejects with an `AggregateError`. Orphan deletes are batched per listed
  page and counted only when R2 confirms them.
- Uploads: `replaces` is honored only for a same-purpose key that no
  saved setting or block references. `ImageUploadField` never sends it:
  replaced objects go to the daily orphan sweep (24h grace).
- `GET /api/images/*` 404s key shapes the app never writes without an R2
  read, sends an `ETag`, and edge-caches via `caches.default` (cache key
  without the query string).
- `requestMeta` retains transient security metadata for CAPTCHA.
  Retired tracking transports and unused referrer helpers are removed;
  no new profile analytics rows are written.
- `verifyCaptcha`: empty secret = misconfigured; hostname must equal the
  `CORS_ORIGIN` hostname whenever it is set (fails closed if
  unparseable); Turnstile always needs action `contact`; reCAPTCHA v3
  needs action `contact` and score ≥ 0.5.
- tRPC: `isDev` pinned false; an `errorFormatter` strips `data.stack` and
  replaces INTERNAL_SERVER_ERROR messages with "Internal server error".
- Magic link: single admin only, refused while 2FA is on,
  `disableSignUp`, 10-minute links, enabled-gate in a Better Auth
  before-hook (403 before a token is stored); the server gate covers both
  `/api/auth/sign-in/magic-link` and `/api/auth/magic-link/*` and needs
  `magic_link_enabled` to be exactly `"true"`.
- Change email is two-step and returns 400 "Email delivery is not
  configured…" when email is not set up. Password reset sets
  `revokeSessionsOnPasswordReset`. The admin is created with
  `emailVerified = true`.
- `BETTER_AUTH_SECRET` fails closed: empty, or under 32 characters / a
  placeholder on any non-loopback `BETTER_AUTH_URL`, means auth is never
  built; `/api/auth/*`, `/trpc/*`, `/api/upload` and `/api/admin/*`
  answer 503 and `/api/health` reports `auth: "misconfigured"`.
- `DEV_LOGIN` requires the exact flag, strict plain-HTTP loopback
  auth/request/Host values, local Origin/Referer and trusted local proxy
  metadata. Explicit non-development runtimes disable it; the matching
  UI is restricted to local development pages. It never works through
  a public hostname or tunnel and is not bound by Alchemy.
- `alchemy.run.ts` validates the deploy env before touching state
  (`deployEnvErrors`); `LINKDEN_DB_NAME` / `LINKDEN_IMAGES_BUCKET` apply
  to the prod stage only; prod D1/R2 use `delete: false` and a prod
  destroy needs `LINKDEN_CONFIRM_DESTROY_PROD=yes`; the Workers
  compatibility date is pinned (2026-04-24); Alchemy reads app `.env`
  files only in dev mode; standalone Next also loads its own env files. `deploy.yml` deploys only `push` runs from this repo's
  `main` and never cancels a running deploy.
- `backup-db.yml` honors `LINKDEN_DB_NAME`, trims it like the deploy does, and refuses to upload a dump
  with no `user` row. CI runs its jobs in parallel: Vitest in four shards, with
  the coverage floors enforced once on the merged report. Branch protection can
  require the single check `CI OK`.
- `bun reset:password` uses Better Auth's scrypt hash, reads the password
  from a prompt / stdin / `LINKDEN_RESET_PASSWORD`, signs every session
  out, fails when no account matches, and supports `--remote`,
  `--db` and `--disable-2fa`. `--password` is no longer accepted; use the
  prompt, stdin or `LINKDEN_RESET_PASSWORD`. It says when it takes the password
  from that variable, and its example keeps the password file outside the
  checkout. `bun reset:factory` is one
  atomic batch over every data table and asks you to type the DB name for
  `--remote`.
  `bun db:reset` wipes both local dev stores.
- `drizzle.config.ts`: `db:generate` needs no credentials; the `db:push`
  script is gone (push bypasses the migration ledger and the 0007
  trigger).
- `backup.import` replace mode keeps secret settings, upserts blocks in
  place (deleting ids missing from the backup, so click history of
  restored blocks survives) and never wipes the contact table (only
  messages absent from the backup are deleted; the newest 500 backup
  messages are upserted). Import accepts what export emits (ISO dates;
  epoch ms still accepted), maps retired block types, skips secret keys
  and counts them; the response adds `skipped.contactSubmissions`. Caps:
  500 blocks, 500 settings, 5000 contacts on the wire / 500 written.
- Wallet: `updateSigningKeys` refuses text that holds more than one certificate
  or key, normalizes base64-wrapped PEM to raw PEM,
  keeps base64 DER certs and rejects unloadable material (EC keys,
  PKCS#12, garbage) with BAD_REQUEST; `getSigningStatus` booleans mean
  "configured and loadable"; the `.pkpass` route caps field sections with
  `PASS_FIELD_LIMITS`; a wrong `WALLET_SIGNER_KEY_PASSPHRASE` fails with
  "Unable to load wallet signer key (wrong passphrase?)". Empty pass-field
  keys are rejected with the section and field number.
- vCard output is RFC 6350 escaped (no CR/LF injection), always has an
  `N` line, puts department in `ORG` and reduces URL `TYPE` to a token.
- Blocks: the server assigns positions (append at `MAX(position)+1`;
  Undo re-inserts at its old slot in one batch); lists order by
  `(position, createdAt, id)`. `stripHtml` strips only real tags and no
  longer decodes entities (`<jane@corp.com>` and `x < 5` stay verbatim).
- `danger.resetEverything` derives its table list from every table in
  `@linkden/db/schema`, so new tables (like `two_factor`) are wiped too.
- `getPage` is one D1 batch reading only `PUBLIC_PAGE_SETTING_KEYS`,
  honors privacy/terms URL vs text mode and falls the consent banner's
  privacy link back to `branding_pp_url`. Insights day buckets use the
  admin timezone's current UTC offset. Timezone validation uses
  `Intl.DateTimeFormat` (UTC, Asia/Kolkata, Europe/Kyiv accepted).
- `version.checkUpdate` is admin-only with a 5s timeout and a
  per-isolate cache (6h ok / 10min failure; `force` reuses an answer under 60s old),
  returning `status: 'ok' | 'unavailable'` plus `reason`. A pending GitHub request is
  not shared between requests, so a closed tab can't leave later checks waiting.
- Hashed build files and fonts are sent with a one-year immutable cache time
  (`apps/web/public/_headers`).
- The published static page now sends `Strict-Transport-Security: max-age=31536000`
  and `Cross-Origin-Opener-Policy: same-origin`, the same as the live app. HSTS
  covers this host only, not its subdomains.
- `robots.txt` lets crawlers fetch `/api/vcard` so they can read its noindex header.
  The contact card file of a published static page sends the same header,
  `X-Robots-Tag: noindex, nofollow`.
- The deploy stops when Cloudflare's answer has no usable restore point, and its last
  check no longer accepts any redirect as the public page. That check looks for the
  public page itself, so the words in a block can't fail it, and it waits until the
  API reports the deployed commit (`DEPLOY_SHA`), not only the version. It also waits
  for the web build of this deploy (`/BUILD_ID`), so the version before can no longer
  pass it.
- The type check covers the tests of the scripts, the deployment and the browser. The
  browser tests also open the built app, with the production security policy
  (`PW_BUILT=1`), and a test that passes only on a second try now fails the run.
- `reset:factory` and `reset:password` stop at an unknown or repeated flag.
- Web: root layout metadata is static (profile/SEO/OG/favicon metadata
  moved to `app/page.tsx`); block icons resolved server-side;
  the public admin shortcut performs no session probe; an API outage
  on legacy `/` renders `app/error.tsx` with HTTP 500. Its service worker
  uses cache `linkden-v7-<version>`, rejects redirected/non-root
  navigation responses and answers a 5xx on `/` with the last good copy, if it
  has one. Native public pages retire the old worker/cache; `/og` runs on Node with the Workers Cache
  API (anonymous requests always render the stored profile); the CSP
  (`contentSecurityPolicy()`) allows the CAPTCHA providers; `/` sends
  `Accept-CH: Sec-CH-Prefers-Color-Scheme`.
- Admin: `useSettingsForm` saves only changed keys and keeps unsaved
  edits across refetches; one module-level unsaved guard (beforeunload,
  capture click, Navigation API `traverse`); `PreviewColumn` keeps the
  block editor mounted while collapsed; every admin route has a server
  `layout.tsx` title; login honors `?from=` via `safeAdminRedirect`.
- `@linkden/env/web` no longer uses t3-env or zod (same import path and
  shape, still validates at import/build time; `SKIP_ENV_VALIDATION`
  honored).
- Email: `ContactNotificationProps` has `whereMet` and `blockTitle` in
  place of `subject` (phone and company removed); the footer links to
  the GitHub repo; a send times out after 10s and throws
  `Failed to send email (<status>): <message>` without the API key. An
  unset `email_provider` means Resend.
- UI: `Alert` no longer defaults to `role="alert"`; the sidebar shortcut
  is Cmd+B / Ctrl+B (ignored in editable fields, disabled below md);
  `SidebarMenuButton` sets `aria-current="page"`; Switch/Checkbox disabled
  styles key off `data-disabled`. Security upgrade: next 16.5.3,
  @opennextjs/cloudflare 1.21.2, hono 4.13.28.
- Dependency upgrade: React 19.3.1, Base UI 1.10.0, tRPC 11.37.2,
  TanStack Query 5.108, wrangler 4.177.0, Tailwind CSS 4.3.5 and
  lucide-react 1.96 (the docs app stays on its pinned 0.577).
- Dependency patches: one `@codemirror/view` (6.44.5), vite 7.3.8, ws 8.23.4,
  undici 7.30.5, drizzle-orm 0.45.4, docs zod 4.6.7, `@types/node` 24,
  dotenv 18, Biome 2.6.12, Playwright 1.66, `@hono/trpc-server` 0.4.3 and
  `@paper-design/shaders-react` 0.0.84, plus overrides for transitive packages
  with published fixes. Hono 5 and Vitest 5 are held for a separate upgrade.
- node-forge 1.5.0 (it signs the Wallet pass), minimatch 11.0.28 and js-yaml
  4.3.3 close every advisory that has a fix LinkDen can take. Four are left,
  all in build and deploy tools: two about the development server of esbuild
  (drizzle-kit, fumadocs-mdx), which LinkDen never starts, and two in glob 14,
  whose fixes are in glob 15 only. `osv-scanner.toml` ignores them until
  2027-03-31, each with its reason. The advisory scan in CI now fails the build
  and CI OK on a new advisory.
- Better Auth 1.7.32. The link sent to a new email address now changes the
  address for whoever opens it and signs nobody in (`change-email.test.ts`
  pins it with two-factor on and off). Enabling two-factor answers by method,
  and only `totp` carries the key.
- Admin console uses four destinations and path-segment sub-tabs on the
  existing Base UI components; legacy routes 307 from `proxy.ts`.
- First run is WordPress-style: `/` answers a 307 to `/admin/setup` while
  no admin exists (server-side `redirect()` in `app/page.tsx` when
  `getPage` has no profile), as `/admin/login` already did client-side.
- Uploads are stored as origin-relative `/api/images/…` paths
  (`imageUrlSchema`, `UPLOADED_IMAGE_PATH`; the `url` setting kind accepts
  them). Public renderers use `safeImageSrc`, which also reduces a leftover
  absolute upload URL to its path, and `createPublicationSnapshot`
  resolves upload paths against the snapshot's public origin.
- Consent: an outdated (legacy / older-version) choice grants nothing while
  the banner is on; a decline is still honored.
- `blocks.update` validates the merged row (stored + new type, config and
  embed fields; a missing stored config counts as empty).
- `deployEnvErrors` requires bare-origin `BETTER_AUTH_URL`, `CORS_ORIGIN`
  and `NEXT_PUBLIC_SERVER_URL` (a trailing slash made the client call
  `//trpc`; the error never echoes the value) and, in legacy mode, all
  four URLs equal to the site origin (`https://SITE_DOMAIN`, else
  `NEXT_PUBLIC_SITE_URL`). Web Worker invocation logs are off too.

#### Removed

- The Gravatar lookup in the editor, with `lib/gravatar.ts` and its MD5 helper.
- The `WolfLogo` component and the docs site's static `landing/share.jpg`.
- The unused `--glass-tint-1` and `--glass-tint-2` tokens.
- `recharts` and `@hono-rate-limiter/cloudflare`, which nothing imported.
- The historical profile dashboard components and duplicate validation helpers.
  Stored analytics rows stay until the daily cleanup removes them.
- The `SETUP_TOKEN` first-run gate: server check
  (`apps/server/src/lib/setup-token.ts`), wizard field, `x-setup-token`
  CORS header, Alchemy binding and `turbo.json` / `deploy.yml` /
  `.env.example` wiring. The single-admin DB trigger is unchanged.
- The `WelcomePage` splash shown on `/` before setup.
- Public `GET /api/wallet-pass` and the footer wallet button (download is
  now `GET /api/admin/wallet-pass`, session-gated).
- tRPC procedures `public.getVCard`, `public.getBranding`,
  `analytics.recentClicks`, `analytics.purgeExpiredData`, `blocks.get`,
  `forms.get`, `version.current`, `wallet.applyPreset`. Analytics inputs
  accept only `{ period: 7d | 30d | 90d | all }`.
- `.github/workflows/check-social-icons.yml` and its script/data.
- `.p12` uploads for wallet signing keys.

#### Fixed

- Design pages scroll to the card named in the address once the loaded form is
  drawn (`components/admin/appearance/design-form.tsx`). The cards' own
  `scroll-mt-20` is gone, because the shell already sets `scroll-padding-top`.
- `useSettingsForm().discard(onUndo)` runs a callback when its Undo takes
  effect, so a page can bring back what it keeps outside the form;
  `StickySaveBar` calls `onDiscard` without the click event. A disabled
  `ChoiceGroup` keeps the arrow keys and Space from scrolling the page.
- Docs: callout text has a 26px line, so inline code on neighbouring lines no
  longer touches (`apps/docs/src/app/global.css`).
- A bad link or over-long legal text in the choice not in use no longer fails or cuts
  the Branding save, and stays in its box until you fix it or discard it.
- An embed block stored with an unknown type, such as `constructor`, no longer stops
  the whole page. It is treated like any other custom embed.
- Public links and external images use the exact address the safety check read, so a
  malformed stored link such as `https:example.com/x` can't open a page on your own
  site.
- Share images drew all text in one weight of a fallback font, and long names or
  bios could run past the edge. Text sits in bounded boxes, steps down in size and
  keeps 4.5:1 contrast in every theme.
- Static pages lacked the share image's width, height and alt text.
- The maskable app icon was a rounded tile that Android could crop. It is now a
  full square, and the docs site has a PNG Apple icon instead of an SVG.
- Oversized API requests get a usable 413 without cancelling the unread request
  stream. Streamed bodies still have their actual byte count checked.
- The lazy custom CSS editor keeps text typed while it loads.
- Contact forms missing from public pages after upgrading (legacy
  `form` / `contact_form` rows).
- The footer vCard download 404ed when the page had no vCard block.
- On the live page, `public.submitContact` refuses a message for a form that is
  hidden, a draft or outside its schedule. Before, any other open form let it through.
- `bun reset:password` wrote a hash Better Auth could not verify and only
  touched one local store; `bun reset:factory` reported success after
  failing and was not atomic.
- Enabling 2FA locked the admin out (no login step); the first magic-link
  sign-in could delete the admin's password (unverified email).
- Theme overrides only applied in light mode; Insights trends showed
  `+100%` for "All time" and dates shifted west of UTC.
- Social URLs doubled their prefix when a profile URL was pasted.
- Block reordering did nothing after the admin redesign: `restrictToParentElement`
  measured each row's own `<li>`. The list now has its own drag limit, and
  `e2e/block-list.spec.ts` covers keyboard and mouse reordering.
- The wallet builder preview left empty primary and secondary sections blank; it
  now shares `withProfileFallback` (`@linkden/validators/wallet`) with the signed
  pass.
- Public renderers re-check social and custom map links (`safeHttpUrl`)
  and image `src`/thumbnails (`safeImageSrc`); image-only links get an
  accessible name; segmented and toggle controls use
  `border-input-border`.
- The documentation's files are sorted by path before the page tree and the search
  index are built (`apps/docs/src/lib/source.ts`), so equal search results come in
  the same order on every machine.
- The coverage floors for the editor's logic files sit about three points under the
  merged report, and `packages/db/src/live-links.ts` is in the coverage scope.
- Tests no longer run into each other: a save a test left unanswered gave up 30
  seconds later and read the server mock in whichever test ran by then, and a toast's
  countdown closed it in a later test. Each such test now ends what it starts, the
  Wallet, Data and block editor test files fail a test that leaves a save open, and
  the Blocks and Inbox harnesses end every toast after each test.
- Checks that could not fail were corrected in 18 unit test files and 5 browser
  specs. The kinds: a wait for a button to go that looked for its idle name while
  the button was called "Saving…", `toBeEnabled()` on a button that is locked with
  `aria-disabled` only, and a search for a text in a form the page never shows.
  No fault of the app was behind any of them. The browser tests' API stand-in
  (`e2e/editor-api.ts`) records a write that it refuses, so a test that expects
  no write sees it.
- The design guide's pictures were taken again, and each was compared with its
  alt text, caption and manifest line: 77 texts corrected, 11 pictures that no
  page used removed, and the capture scripts changed where a frame cut a line of
  text or showed a neighbour's edge. `scrollClearOfBar` in
  `scripts/design-screenshots/groups/_shared.ts` scrolls on until no line is cut
  by the save bar. The captures hide the editor footer's Development badge
  (`STABILIZE_CSS`; `showDevBadge` keeps it for the two pictures whose words
  name it), take the split public page at 1440×940 so its fifth link is whole,
  and take setup's first step in light only, as the other steps.
- Docs `Screenshot` caps each picture at the width it was taken, and keeps
  240px for the caption under a narrower one. `ScreenshotGrid` has a 24px row
  gap, and three columns only where each keeps 13rem. `.ld-stage-pass` takes
  the pass's own 20px corner. `DocsTocAside` and the bar of `DocsToc` are `nav`
  elements named "On this page". `typed` hands the search dialog the caret and
  the selection with the words, read once when the stand-in closes.
- The rail's Inbox count starts where the icon ends (`left-[2.625rem]`): at
  40px their edges met on a 1x screen.
- `Button` has `leading-[1.4286]` in place of `calc(1.25/0.875)`: that came out
  just under 20px and Chromium then set the label 1px high. The docs 404 buttons
  follow. `TabsList` draws its line as a background, with a border in forced
  colors.
- `PW_ENGINE=webkit` or `firefox` runs the browser suite in Safari's or
  Firefox's engine (`playwright.config.ts`; Firefox has the desktop project
  only). The specs no longer assume Chromium: `pressTab` sends Option+Tab in
  WebKit, the tests that need the browser's own text size or layout-shift
  entries skip with a reason elsewhere, `devLogin` keeps the service worker
  from registering so faked answers are used, and visits that hold a script
  back wait for `domcontentloaded`. New `e2e/engine-styles.spec.ts` and two
  date cases in `e2e/block-editor.spec.ts` hold the engine faults fixed here.
  `.github/workflows/e2e.yml` runs these two and `e2e/engine-focus.spec.ts` in
  Firefox as well. The first wait of "a pasted address becomes a link" and of
  the Inbox's first case has 15 seconds: a rate-limited session check retries
  for up to 11, and a case that needs a second try fails the run.
- `DateTimeInput` no longer lets React write the field's value: React also
  writes the attribute, and on that Firefox drops the other parts of a
  half-typed date. A layout effect writes only a value that comes from outside.
  `CollapsibleSection`'s heading and "Clear schedule" use `FOCUS_ON_RELEASE`.
  So do the two buttons under the JSON box and the contact card's "Add a link"
  and "Remove link" buttons in `block-edit-panel.tsx`: an error that appears
  when the field is left moved the button away from the press.
  With `type="date"` it is also the Birthday field of the contact card (Design
  → Branding and the block editor), whose checks refuse `UNFINISHED_DATE`: the
  card's schema takes any ten letters. No plain `Input` is a date field now.
  The mark for a half-typed date never outlives its field: `setEnabled` and
  `reset` of the card's form and `withTypedTimes` of the block editor put the
  saved birthday back. Both forms check the birthday with `dayError`, which
  leaves the stored one alone. The field reads "" for a value that is no date,
  and no longer reports that as a clearing. In Safari, Discard also empties
  half a date typed over such a value.
  An empty one has `data-empty` and is painted with `-webkit-text-fill-color`:
  Safari makes the `color` of a date's unfilled parts paler, and the muted
  color came out at 1.72:1.
- `useVisibleErrors` shows the error of a field left by a mouse press or a tap
  when the press ends, through `afterPress` (`apps/web/src/lib/after-press.ts`).
  Nothing moves while the button is down, so every control under a field takes
  the first press and a Select or menu stays open. Leaving a field by key or
  from code is unchanged. A release that never reaches the page is made up for
  by the next press, the next key or a mouse move without a button. `clear`,
  `forget` and unmounting drop an error that still waits. `FOCUS_ON_RELEASE`
  stays for movement that does not come from the hook. In the browser tests
  `slowPress` (`e2e/page-checks.ts`) holds a press until the layout is drawn.
- `Select` has `positionMethod="fixed"`. Base UI scrolls the chosen option into
  view when a list opens, and with an absolute list that scrolled the page under
  a held press. `e2e/engine-focus.spec.ts` holds a slow press on Time zone.
- Removing a link of a contact card moves the error states of the links after it
  up one row (`block-edit-panel.tsx`, `vcard-section.tsx`).
- `settings.sendTestEmail` answers a 4xx without its own sentence with "refused
  the email" and what to check. "Try again later" is left for a 429, no answer and a 5xx.
- `index.css` has `:focus-visible { @apply outline-ring; }` after the `*` rule:
  Tailwind's `::-moz-focusring` reset set `outline: auto` and so took the text
  color in Firefox. The `focus-ring` utility also matches a date field on
  `:focus`, which is all Safari's engine gives it. A date field has no
  `scroll-margin` while it is pressed (`:active`): a press focuses one of its
  parts, Firefox and Safari then scrolled by the margin, and the release
  missed the calendar button.
- `use-keyboard-inset.ts` scrolls a text field that Tab left under the save bar
  into view on keyup: Safari's engine ignores `scroll-margin` on Tab. The Add
  button on Social links and the unsaved-changes click guard focus what was
  pressed, because Safari does not focus a pressed button or link. New
  `e2e/engine-focus.spec.ts`.
- `documentGround` (`page-palette.ts`) writes a style element into the live
  and the static page that gives `<body>` the page's background: for the mode
  `<html>` names, else, without JavaScript, for the starting mode on
  `.ld-theme`. Safari on iPhone (measured on iOS 27.2) ignores `theme-color`
  and colors each of its own bars with `<body>` when nothing fixed or sticky
  is at that edge, and `<body>` kept the base palette. `BrandPage`'s frame and
  ground are `sticky` at a distance that never holds: that browser takes a
  bar's color from a sticky element at that edge first.
- The public entrance `ld-rise` moves 8px and no longer fades. Chrome leaves
  content that is first painted invisible out of Largest Contentful Paint, also
  after it has faded in, so the privacy banner's text, which arrives with
  JavaScript, was the largest paint: 3.2 s in Lighthouse's phone run on the
  static sample page, now 1.4 s. A fade from half visible would fix that too, but
  leaves text under 4.5:1 for half a second. The social icons have no entrance of
  their own: they rise with the profile card that holds them.
  `e2e/public-page.spec.ts` checks the last largest paint on a page whose content
  is larger than the banner's text. With little text and no picture the banner's
  paragraph is still the largest.
- zod no longer asks the browser whether it may use eval. Unasked, it tries
  `new Function("")` once, when the first object schema is built. The editor's
  Content-Security-Policy has no `unsafe-eval`, so the browser reported the
  refusal on every editor page, sign-in included, and Lighthouse's best
  practices score for the sign-in page was 96. `packages/validators/src/zod-config.ts`
  sets `jitless`, and the score is 100. Parsing is as fast as before where the
  app runs: Workers and that policy never allowed the compiled path. A test
  beside it holds that every file that builds an object schema loads the
  setting, and `e2e/smoke.spec.ts` holds the sign-in page of the built app.
- In dark, the highlighted row of a menu and the highlighted option of a select
  get a 1px edge that clears 3:1 (`--info-border`, or `--destructive-border` for
  Delete). The fills alone are 1.08:1 and 1.02:1 against the menu. The docs
  site's dark phone menu takes its well color from the rule the search dialog
  uses, and `palette-parity.test.ts` holds its plane.
- The editor's footer is hidden while a whole page loads for the first time:
  `LoadingRegion` takes `page` for that (`data-page-loading`). On a phone the
  footer stood above the tab bar and moved out of view when the content came: a
  layout shift of 0.142 on Blocks in Lighthouse's phone run, and 0.03 to 0.06 on
  Profile, Social links and Email. Measured again with a slow answer: 0. A region
  inside a page, such as the Inbox list after a filter press or the nightly copy
  check, leaves the footer in view. `admin-footer.test.tsx` holds the mark on the
  route fallback, Design, Blocks, Email, Spam protection and the Inbox.
- `useVisibleErrors` has `forget(name)` for a field whose value something other
  than the person changed. Custom starts with blank color fields, so picking it
  forgets the errors of a refused save on all four. Undo marks only a color it
  brings back wrong, with the field's name, so that error shows and is said
  again. With more than one wrong color it says the first in form order, also
  after a refused save: `undoThemeSelect` forgets the color errors still showing,
  then touches the wrong ones in reverse order.
- The fill advice of `ColorField` is in the field's `aria-describedby`.
- Docs: "Try it on your computer" no longer goes from its h1 to an h3.
- Docs: the code font's stand-in is no longer the Arial-based one of `next/font`
  (`adjustFontFallback: false`); `--font-mono` names fonts that are nearly as
  wide next: Menlo, DejaVu Sans Mono, Liberation Mono and Courier New. On the
  troubleshooting page 8 blocks changed height when the font came (218px in
  all); now 2 do (27px).
- Public page: the Close button of the privacy policy and QR dialogs takes its
  focus color from the page (`outline-current`) and draws the ring inside the
  button, because the 28px public corner cut it. That corner is 28px at every
  text size in all the page's dialogs: an inline style with `DIALOG_RADIUS`
  (`components/public/page-colors.ts`) replaces `rounded-2xl`, which grew with
  the text and cut the ring again. The contact dialog uses the `--scrim`
  backdrop of the other dialogs instead of its own blurred gray and has their
  1px edge (`palette.border`), which also serves forced colors. With a spam
  check it is at least 302px wide where the screen allows it: the check's 300px
  and the edge. Its Close button has the button radius, and its cross ends
  on the fields' edge at every text size: one length (`closeInset`) is both the
  negative margin and the padding of Close, never nearer than 0.25rem to the
  dialog's edge. The fields' placeholders are hidden with opacity: in forced
  colors the transparent color was repainted, so each label showed twice.
  `e2e/public-page.spec.ts` checks the place of Close in the three dialogs at
  100% and 200% text, and the spam check's 300px on a 320px screen.
- Landing page: the description of the editor picture matches the picture.
- Editor: `PreviewColumn`'s header row wraps. `PreviewModeControl` and the Hide
  button share one wrapper that goes under the title together, and the view
  control has an 8rem basis. At 200% text the title broke inside the word. In
  the rail the preview frame gives way down to 240px (it was 320px), and the
  area under the header scrolls when its parts are taller than the column. At
  200% text in a 900px window the note under the frame was clipped.
- Block editor: a link's Title is `optional` and has a hint, because a link
  without a title is saved and shown as "Visit example.com". Specs find the
  field as "Title (optional)".
- Social links: `NetworkRow` mutes its label while the network is off (6.86:1 in
  light, 8.13:1 in dark). The field's own text is unchanged.
- Two-factor: `CopyButton` takes its neighbor as children and keeps a reserved
  status line under the row, so a press no longer moves Download codes.
- Wallet pass: `PassImageSlots` uses `ImageUploadField`'s `logo` look for Icon
  and Thumbnail. Crop and saved size are unchanged.
- Error messages: every message a person sees ends with a full stop, except one
  that ends with an example, such as an address. 46 messages gained a
  full stop. Six of them are server messages, so an API client that compares
  the text must follow: "That
  isn't your current password.", "This block no longer exists.", "This block
  changed since you opened it.", "Sign-in links can't be used while two-factor
  sign-in is on.", "Send the image as multipart/form-data." and the "Invalid
  upload purpose." message, which ends with the list of purposes. The password
  form no longer adds a full stop of its own after the message, which doubled
  it for one message. The Data
  page's test reads the wrong-password text out of `danger.ts`, so the two
  sides can't drift.
- Block editor sheet: the scroll margin under a field leaves room for its error
  line, and a pressed date field scrolls its frame into view, because a date
  field has no scroll margin of its own. On a phone the error under a half-typed
  schedule date stood behind the sheet's footer once the field was left. The
  `edit-config` (JSON) error is scrolled into view one frame after it appears,
  only when it ends below the sticky footer: the notice that locks the fields
  appears above it, Safari has no scroll anchoring, and no browser anchors at
  scroll position 0. An error that comes back while the person types waits until
  they leave the box, and each appearance scrolls once at most. A focused field
  in the form stays in view. The panel on a computer is unchanged.

#### Security

- Same-origin writes: POSTs to `/trpc/*` and `/api/upload` must come from
  `CORS_ORIGIN` (normalized) or the request's own origin, with a
  `Sec-Fetch-Site` fallback, else 403. Body limits: 64KB on
  `/api/auth/*`, 1MB on `/trpc/*`, 16MB only when every procedure in the
  request is `backup.*` (the web client sends those through `splitLink`
  as their own request). `bodyWithinLimit` counts actual bytes even when
  `Content-Length` understates them and cancels oversized streams before
  parsing.
- Request and error logs omit query strings and redact token-bearing reset
  paths (`redactLogPath`, also applied by `logError`); invocation logs are
  disabled for both Workers in IaC and Drizzle bound parameters are
  removed from structured error descriptions.
- 2FA `accountLockout` is set explicitly (5 failures → 1h) on top of
  Better Auth's 5-per-challenge cap, with a test that fails if it is
  disabled. With 2FA on, a signed-out email-change verification or an
  older magic link cannot create a session.
- Password reset and magic links are counted before one is stored
  (`countLiveLinks`, `@linkden/db/live-links`). With four of a kind still live, a
  request stores and mails nothing and gets the same answer. A link whose email fails is
  deleted, so it does not count.
- Password, sign-in email and two-factor changes write an `account.*` entry to
  `audit_log`, without the address. `/api/auth/verify-password` no longer answers
  over HTTP, so a session can't be used to test passwords.
- Enabling magic link is refused without a configured email transport or
  while 2FA is on, for `settings.update`/`updateBulk` and backup imports
  (`assertMagicLinkAllowed`).
- Inbox `mailto:` links are percent-encoded so a stored contact email
  can't add Bcc/Subject headers.
- tRPC error responses no longer carry stacks or internal messages.
- `stripHtml` no longer scans to the end of the text for each unclosed tag, so one
  crafted contact message can't hold the API for seconds. It also turns invisible
  control characters into spaces: the nightly copy counts a text that holds one six
  times, so a few days of such messages could stop the copy.
- Custom CSS in the editor preview: strings, comments and addresses are now read the
  way the browser reads them, so CSS from an imported backup can no longer call
  another host or restyle the editor.
- A stage other than `prod` can no longer take over a production Worker, database,
  bucket, route or address. Stage names that start with `api` or `public` are refused,
  on a destroy too, and a stage's custom address must have the stage name in it, before
  the ending: `links.example.dev` is refused for a stage called `dev`.

## 0.5.0 — 2026-08-21

### ✨ What's new

- **LinkDen deploys for real now.** The production deploy pipeline works
  end to end on Cloudflare. Your site and its API live on one hostname
  (for example `https://links.yourdomain.com` with the API under
  `/api/*`), so there is no cross-site cookie juggling and admin login
  no longer bounces you back to the login page.
- **Custom domain in one setting.** Set `SITE_DOMAIN` and redeploy.
  LinkDen attaches the domain to the web app and routes the API under
  it. No dashboard clicking, no manual DNS records.
- **Daily database backups.** A scheduled job exports the D1 database
  every day into a private R2 bucket (`linkden-backups`), kept for
  30 days. Restore steps are in the troubleshooting docs.
- **You will know when email is not set up.** The dashboard shows a
  banner when no email API key is configured (password reset and magic
  links need it) with a direct link to the Email settings tab.
- **Wallet pass editor, iOS style.** The Apple Wallet builder now looks
  and works like the Wallet app: a centered pass preview with a bottom
  tab bar (Business, Images, Context, Colors, Background), live AA
  contrast badges on custom colours, and an "Unsaved" chip so you never
  lose an edit.
- **Better keyboard and screen-reader support.** Bottom sheets (mobile
  preview, block editor, connections detail) trap focus, close on
  Escape, and restore focus when dismissed. Every admin page has one
  real heading. Colour fields warn you when text will be hard to read
  and offer a one-tap fix.
- **Theme preset names.** "Light" is now "Classic" and "Dark" is
  "Graphite". Your saved choice is unchanged.
- **Contact form delivery works.** Email, database, and "both" delivery
  modes now do what they say. Submissions are stored before the email
  goes out, so a mail failure never loses a message.
- **Password reset works.** The reset link on the login page now calls
  the right endpoint.
- **Faster admin sessions.** Session lookups for page loads are cached
  in the cookie for one minute, so admin pages stop hitting the database
  on every request. Anything that changes data still checks the database,
  and changing your password now signs out every other browser.

### 🔧 Technical

#### Added

- Same-origin routing model in `packages/infra/alchemy.run.ts`: the web
  worker (`linkden`) owns `SITE_DOMAIN` as a Cloudflare Custom Domain;
  the API worker (`linkden-api`) gets Routes `SITE_DOMAIN/api/*` and
  `SITE_DOMAIN/trpc/*`. Routes run before the custom-domain worker, so
  `BETTER_AUTH_URL`, `NEXT_PUBLIC_SERVER_URL`, `CORS_ORIGIN`, and
  `NEXT_PUBLIC_SITE_URL` are all `https://SITE_DOMAIN` in production.
  Unset `SITE_DOMAIN` deploys to `workers.dev` (staging).
- Service binding `API` from the web worker to the API worker. SSR
  fetches go through `apps/web/src/lib/server-api.ts` (`apiFetch`),
  because a worker `fetch()` to its own zone bypasses routes. Falls back
  to `NEXT_PUBLIC_SERVER_URL` in local dev.
- `NEXT_PUBLIC_SITE_URL` (validated with `z.url()` in
  `packages/env/src/web.ts`) drives `metadataBase`, `robots.ts`, and
  `sitemap.ts`. The `example.com` fallbacks are gone; the `localhost`
  default only applies outside production builds, and `alchemy.run.ts`
  fails the deploy when the variable is empty or does not match
  `https://SITE_DOMAIN`.
- Explicit Alchemy stage (`ALCHEMY_STAGE`, default `prod`) and resource
  names: `linkden-db`, `linkden-images`, `linkden`, `linkden-api`,
  `linkden-backups` (R2, 30-day lifecycle expiry). Non-`prod` stages get
  the stage as a name suffix so a `dev` deploy is independent of
  production. **Upgrade note:** installs deployed before this release have
  Alchemy-generated names (`linkden-database-runner`,
  `linkden-images-runner` from CI); set `LINKDEN_DB_NAME` and
  `LINKDEN_IMAGES_BUCKET` to those before deploying or the `prod` stage
  creates an empty database and bucket. See the Cloudflare self-hosting
  guide.
- `.github/workflows/backup-db.yml`: daily `wrangler d1 export` to
  `linkden-backups/d1/<date>.sql`.
- Structured JSON error logs: Hono `app.onError`, tRPC `onError`, and a
  `try/catch` around `scheduled()` in `apps/server/src/index.ts`.
  Worker invocation logs enabled via `observability`.
- `/api/health` reports `email: configured | missing` next to
  `database` and `version`.
- Dashboard email-missing banner linking to `/admin/settings?tab=email`
  (the settings page now reads `?tab`).
- Tests: `apps/server/src/__tests__/health.test.ts`,
  `apps/web/src/app/__tests__/sitemap.test.ts`,
  `packages/auth/src/__tests__/cookie-config.test.ts` (Secure, HttpOnly,
  SameSite=Lax, no `Domain=`).
- Shared `Sheet` primitive (Base UI Dialog) with a `breakpoint` prop
  that auto-closes past its breakpoint; replaces three hand-rolled
  bottom sheets ([#51](https://github.com/MrDemonWolf/linkden/pull/51)).
- `ColorField` `contrastAgainst` prop: live WCAG ratio badge and a
  "Fix" chip backed by `getReadableTextColor`; wired into appearance
  custom colours and block custom bg/text colours ([#51](https://github.com/MrDemonWolf/linkden/pull/51)).
- `Tabs variant="bar"` (icon over label, roving tabindex) for the iOS
  style wallet editor ([#52](https://github.com/MrDemonWolf/linkden/pull/52)).
- `@linkden/db/testing` in-memory libsql helper (`createTestDb`) for
  integration tests; `settings-registry.ts` drift test; CAPTCHA,
  upload-signature, retention, embed-registry, and batch-rollback tests
  ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Daily retention cron (`scheduled()` handler) pruning analytics,
  sessions, contacts, and audit rows, plus an orphan R2 image sweep with
  a 24h grace window ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Contact form delivery (`email` / `database` / `both`) through
  `packages/email` ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- CI security job: OSV scanner plus a CycloneDX SBOM artifact
  ([#53](https://github.com/MrDemonWolf/linkden/pull/53)). The scan is
  report-only for now (open advisories are all dev-tooling transitives);
  `osv-scanner.toml` is in place for dated ignores once it is switched to
  blocking. `next` bumped to 16.2.11 and `hono` to 4.13.3.

#### Changed

- `apps/web/src/app/api/og/route.tsx` moved to `app/og/route.tsx` so the
  OG image route no longer collides with the `/api/*` Worker route.
  `layout.tsx` and the SEO settings section point at `/og`.
- Better Auth `session.cookieCache` enabled (`maxAge: 60`, options in
  `packages/auth/src/auth-options.ts`, shared with the cookie test).
  `createContext` and `/api/upload` pass `disableCookieCache` for non-GET
  requests, so mutations always read the session table and a factory
  reset or revoke takes effect immediately; GET reads may lag by up to
  60 s. `changePassword` sends `revokeOtherSessions: true`. Stale
  cross-subdomain cookie comments removed from `packages/auth/src/index.ts`.
- Deploy workflow: Node version pinned via `.node-version` (`24`),
  `setup-node` SHA-pinned, `SITE_DOMAIN` and `NEXT_PUBLIC_SITE_URL` read
  from environment variables, both added to `turbo.json`
  `passThroughEnv`. Docs deploy builds with
  `NEXT_PUBLIC_BASE_PATH=/linkden`.
- Alchemy state moved from the deprecated `D1StateStore` to the shared
  `alchemy-state` `CloudflareStateStore` worker; `ALCHEMY_STATE_TOKEN` is
  now required at deploy time
  ([#54](https://github.com/MrDemonWolf/linkden/pull/54)).
- Alchemy runs under Node via `tsx` (Bun segfaults on the Alchemy
  program, exit 132). Deploy secrets declared in `turbo.json`
  `passThroughEnv` so Turborepo strict env mode passes them through
  ([#55](https://github.com/MrDemonWolf/linkden/pull/55)).
- Wallet editor rebuilt around a `DeviceFrame` preview hero with an
  in-flow translucent sheet; state model, tRPC contract, and `wallet_*`
  keys unchanged ([#52](https://github.com/MrDemonWolf/linkden/pull/52)).
- Dashboard and appearance headers render via `PageHeader`;
  `DesktopTopBar` label demoted to a non-heading kicker so each page has
  one `h1` ([#51](https://github.com/MrDemonWolf/linkden/pull/51)).
- Theme preset display labels: "Light" → "Classic", "Dark" → "Graphite"
  (persisted keys untouched) ([#51](https://github.com/MrDemonWolf/linkden/pull/51)).
- Settings metadata (sanitizer kind, max length, secret/mask, backup
  policy) consolidated into `packages/validators/src/settings-registry.ts`;
  settings, wallet, and backup routers derive from it
  ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Backup import, block reorder, bulk settings, wallet config, and danger
  resets run as a single `db.batch([...])`
  ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Version read from `version.json` only, compared with `compareSemver`
  ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Next 16 `middleware.ts` renamed to `proxy.ts`; tsdown `noExternal`
  replaced with `deps.alwaysBundle`; dead Wallet "coming soon" branch
  removed ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Shared email, wallet JSON parsing, and embed-provider helpers
  (`parsePass*Json`, one embed registry in validators)
  ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- `check-types` scripts in every code workspace; `@vitest/coverage-v8`
  with a coverage floor enforced in `vitest.config.ts`
  ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).

#### Removed

- Docker, Coolify, and Railway deployment path and docs. Deployment is
  Cloudflare-only ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- `/qr` entry dropped from `sitemap.ts`.

#### Fixed

- Password reset on the login page called a nonexistent endpoint on the
  web origin; it now uses `authClient.requestPasswordReset` against the
  API ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Deploy workflow checks out `workflow_run.head_sha`, the exact commit
  that passed CI ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- `settings.getAll` masked three of six secrets; wallet signing certs
  were returned in plaintext ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- `audit_log` was skipped by full and factory resets
  ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Wallet "Unsaved changes" chip failed AA on the translucent panel;
  keyboard focus is kept when switching editor tabs
  ([#52](https://github.com/MrDemonWolf/linkden/pull/52)).
- Dashboard chrome used hardcoded blue/violet (about 2.5:1 on the day
  theme); consent banner "Accept Selected" and footer pills now read on
  light presets ([#51](https://github.com/MrDemonWolf/linkden/pull/51)).
- Setup wizard surfaces real server errors instead of swallowing them
  ([#51](https://github.com/MrDemonWolf/linkden/pull/51)).
- Backup imports are sanitized; hex-alpha styling guarded
  ([#51](https://github.com/MrDemonWolf/linkden/pull/51)). Imported
  blocks and social networks now go through the same gate as
  `blocks.create` / `social.updateBulk` (`validateBlockImport`,
  `socialNetworkUpdateSchema`): http(s)-only URLs, icon format, per-type
  config. Invalid rows are skipped and counted (`skipped` in the result,
  `backup.import.skipped_rows` audit entry) instead of landing as raw
  `javascript:` hrefs on the public page. The LinkStack importer drops
  non-http(s) links the same way.
- Clearing a block's URL, icon, embed URL, or embed type in the builder
  now persists: the editor sends `""` and the schema's `clearable`
  fields turn it into `null` for the row (`packages/validators/src/blocks.ts`).
- `vcardConfigSchema` is derived from `vcardDataSchema`, so a vCard block
  the builder accepts always passes the stricter download-path parse
  (`/api/vcard`, `public.getVCard`) instead of silently 404ing.
- Public renderers guard stored URLs (`safeHttpUrl`) and look up heading
  levels / icon names with `Object.hasOwn`, so an imported
  `headingLevel: "__proto__"` can no longer crash the server render.

#### Security

- Single-admin invariant enforced by a `BEFORE INSERT` trigger on
  `user` (`0007_single_admin_trigger.sql`), not just middleware
  ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Analytics and CAPTCHA use server-derived `requestMeta`
  (`cf-connecting-ip`, `cf-ipcountry`, UA, referer); CAPTCHA provider is
  an enum that fails closed, with a 10s timeout, `remoteip`, and
  hostname/action verification. Better Auth IP header is
  `cf-connecting-ip` ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Uploads: `Content-Length` rejected before buffering, magic-byte
  signature must match the extension, replaced R2 objects deleted
  ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Rate limits on `/api/auth/request-password-reset` and
  `/api/auth/reset-password` ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Every GitHub Action SHA-pinned with minimal `permissions` blocks
  ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).
- Danger resets, wallet config/preset/signing-key changes, and block
  deletes are written to the audit log
  ([#53](https://github.com/MrDemonWolf/linkden/pull/53)).

## 0.4.0 — 2026-05-10

### ✨ What's new

- **Build a proper Apple Wallet pass.** New pass builder lays out your
  card like a real membership pass — header, primary line, secondary
  fields, image slots, signing keys, and a live preview as you type.
- **Crop every image you upload.** Drag a photo in for your avatar,
  banner, OG image, or wallet logo — a built-in cropper opens with the
  right shape pre-set so nothing comes out stretched.
- **Cleaner settings page.** Settings are now organised into tabs at the
  top with a sticky save bar at the bottom — no more scrolling to find
  the save button.
- **Round or rounded-square social icons.** Pick which shape suits your
  page in Appearance.
- **Big-photo "hero card" layout.** New public-page layout puts a tall
  avatar card up top and stacks your blocks beneath it.
- **Analytics page inside the admin.** See views and clicks without
  leaving the dashboard.
- **Custom login screen.** The split-panel login is now fully
  whitelabel — your logo, your colours, your background image.
- **Setup wizard.** First-time admins get walked through account,
  profile, and theme on a single guided screen.
- **Contact-form inbox.** All visitor messages land in a new
  `/admin/connections` panel with read/unread state.
- **Account page redesign.** Profile, email, password, and danger zone
  are now in calm stacked sections instead of one long form.

### 🔧 Technical

#### Added

- Wallet pass builder (pass.mk-style) with HIG field limits
  (header / primary / secondary / auxiliary / back), template presets,
  image slots, signing-keys section
  ([#31](https://github.com/MrDemonWolf/linkden/pull/31)).
- Universal `ImageCropDialog` wired into `ImageUploadField` with
  per-purpose presets in [`image-crop-presets.ts`](apps/web/src/lib/image-crop-presets.ts)
  ([#31](https://github.com/MrDemonWolf/linkden/pull/31)).
- Admin settings: top-tabs + sticky save bar
  ([#26](https://github.com/MrDemonWolf/linkden/pull/26)).
- `social_icon_shape` setting (`circle` | `rounded-square`)
  ([#23](https://github.com/MrDemonWolf/linkden/pull/23)).
- Hero-card public-page layout, single-column blocks.
- `/admin/analytics` page + shared analytics widgets.
- Split-panel login, sidebar setup wizard, custom login branding.
- `/admin/connections` inbox (uses `forms.*` tRPC router).
- CI workflow: lint / type-check / test / format / build gate
  ([#27](https://github.com/MrDemonWolf/linkden/pull/27)).
- Unit tests for `wallet` + `settings` validators, sanitize utilities,
  and upload validation — focused on security and data contracts.
- `vitest` v8 coverage configuration + `bun run test:coverage` script.

#### Changed

- `/admin/account` redesigned as stacked sections
  ([#28](https://github.com/MrDemonWolf/linkden/pull/28)).
- README and repository guidance refreshed to match the current monorepo
  layout ([#30](https://github.com/MrDemonWolf/linkden/pull/30)).
- Upload validation extracted from `apps/server/src/index.ts` into
  [`apps/server/src/lib/upload-validation.ts`](apps/server/src/lib/upload-validation.ts)
  so the rules are unit-testable.
- Patched + minor dependency upgrades across workspaces
  ([#24](https://github.com/MrDemonWolf/linkden/pull/24)).

#### Fixed

- Narrowed `getLoginShaderPreset` return type to `ShaderBannerPreset`.

#### Security

- Per-route Cloudflare rate limiting:
  `RL_AUTH` (10 req / 60s) for login + contact form,
  `RL_STRICT` (5 req / 60s) for password reset, magic link, sign-up,
  `RL_UPLOAD` (20 req / 60s) for image uploads,
  `RL_PUBLIC` for view/click tracking.
- Triple-check upload validation: file size ≤ 5 MB, extension allow-list,
  MIME-type allow-list, purpose allow-list — defends against
  content-type spoofing.
- Single-user signup lock — `/api/auth/sign-up` returns `403` once the
  first user exists.
- Magic-link runtime gate via `magic_link_enabled` setting.
- Security headers on every response: `Strict-Transport-Security`,
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`.
- R2 image-serving path-traversal guard (`..` rejected).

## 0.3.0

### ✨ What's new

Baseline release. Public profile page, six block types (link, header,
embed, connect, vCard, location), block-level analytics, admin
appearance / SEO / branding panels, vCard export, Apple Wallet pass MVP,
Apple Maps embed for Location blocks, Cloudflare Workers + D1 hosting.

### 🔧 Technical

Documentation sync at commit `1691cc5`. Stack: Hono on Workers, tRPC
v11, Drizzle ORM on D1, Better Auth, Alchemy IaC for deployment.
