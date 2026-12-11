# KBU OnePay — Version 15 (Clean Source Edition)

An independent KBU hackathon prototype for student payments and financial communication.

## Run locally

Extract the ZIP, open this folder in VS Code, and open `index.html` using Live Server or a browser. No build step or package installation is required. Use the same browser origin for student/staff tab synchronization.

## Source files

| File | Responsibility |
| --- | --- |
| `index.html` | Application shell, sidebar, header and dialog |
| `style.css` | Layout, responsive styling and university branding |
| `script.js` | Application state, authentication, routing, student/staff pages, billing, receipts and reminders |
| `lang.js` | English, Myanmar and Thai translations |
| `qrcode.js` | Existing third-party QR library; retained unchanged |
| `assets/` | University logo and banner from the supplied reference |

## Editing guide

Search `script.js` for these identifiers (Ctrl+F in VS Code):

| Task | Identifier |
| --- | --- |
| Login and registration layout | `authView0`, `authView` |
| Student pages | `const P =`, `P.Dorm` |
| Staff pages | `const S =`, `S['Dorm Bills']` |
| Program and major selection | `MAJORS`, `programPanel`, `changeProgram` |
| Tuition amounts and year unlocking | `ensureTuition`, `yearOpen`, `unlockYear`, `yearView` |
| Dorm billing dates and late fees | `dormDates`, `late`, `dormCalc`, `sendDorm` |
| Payment methods | `BANKS`, `METHODS`, `pay`, `payPanel`, `complete` |
| Receipt photos and downloads | `proofHtml`, `uploadProof`, `confirmProof`, `downloadReceipt` |
| Reminders | `renderNotifications`, `sendNote`, `openReminderEmail` |
| Browser navigation | `routeHash`, `restoreRoute`, `go` |
| Profile | `prof`, `saveProf`, `chPw` |

## Demo accounts

- Student: `u660000000001@ms.kbu.ac.th` / `student1234`
- Staff: `finance@kbu.ac.th` / `staff1234`

## Scope and limitations

Payments and receipts are simulations, not official university transactions. Data and demo accounts are stored in browser LocalStorage; session state uses SessionStorage. Gmail reminders open a draft and require manual Send. No background email scheduler or shared server database is included. Tuition amounts are estimates. Use sample data only. Production deployment requires secure server-side authentication and authorization, payment integration, and approved branding assets.

## Cleanup notes

Based on the original Version 15 ZIP. Formatting and section comments were added; two earlier shadowed payment function definitions were removed, retaining their final active implementations. Existing identifiers, storage keys, script loading order and QR library were retained. Dynamic HTML templates remain in JavaScript to preserve their existing behavior. JavaScript syntax was checked; full browser regression testing remains necessary.
