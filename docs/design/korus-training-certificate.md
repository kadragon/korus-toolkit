# KORUS training certificate autofill

The training dialog title explains that uploaded PDFs are analyzed automatically.
The extension collects successful upload confirmations while the file dialog is open.
After the dialog closes, it reads the single confirmed PDF locally and shows the result panel.
A confirmation names a file only by name and size. When different selected files share both,
the extension reads none of them and asks for a single PDF.
It fills empty dates, durations, and explicitly
labeled training content. One explicit duration defaults both time fields, while distinct
actual and recognized durations are kept separate. It shows the extracted
course and institution alongside copy buttons, direct course entry, and institution lookup.
The panel also offers one-click choices for learning method, domestic or foreign training,
and internal or external training. Each choice updates only its own field and shows the
last confirmed selection. The choices are available after closing the native dialog,
including when certificate parsing fails.
The user still controls attachment upload, dialog dismissal, and saving the application.

The toolbar icon opens 교육훈련 실적관리 in a new tab by default. The options page
stores the selected menu ID locally, and the background service worker resolves the
destination from the menu registry. Add a registry entry to offer another destination.

Training detection requires an exact-origin KORUS top page and a KORUS child
frame at `/cm/NUSS_UI/indexForSTD.html`. Within that frame, it requires one
visible form whose ID ends in `HRPFA1500101_NHRPFA013_01_form` and whose
descendants include its `_div_url_btn_attfgNo_search` control. The top URL path
and fragment can vary. Some links to `/poc/mi/IndxCtr/indx.do` carry only an
opaque `#_v=<value>` fragment, without `cmd` or `mId`. The isolated script
observes form insertion and watches visibility changes while a matching form
is present.

The isolated script accepts selections only after the attachment magnifier on the active
training form opens its file dialog. PDF.js and its parser are packaged in the extension.
The extension uses embedded text and does not package external CMaps or use OCR.
It never sends the PDF or its raw text to a service. The institution lookup sends its search term through
KORUS only when the user starts it. The extension stores no document
data beyond the current draft and requests no new browser permissions.

A separate MAIN world script validates a narrow field protocol and updates the current
Nexacro controls through their native setters. The institution lookup requires fresh search
results and a unique exact match. Course entry uses the exact 기타교육과정 row and its native
direct input, and sends no course search. When the certificate names an institution whose
courses KORUS registers (국가공무원인재개발원), the course popup instead searches the course name
once its opening list is shown, selects the unique exact row of the results loaded by that search,
and confirms. PDF text extraction joins a wrapped value that
straddles its vertically centered label. Automatic filling preserves existing values.
An explicit classification click can replace an existing selection.
Local tests use synthetic document and DOM data. Credential-backed browser
verification is performed separately by the operator.
