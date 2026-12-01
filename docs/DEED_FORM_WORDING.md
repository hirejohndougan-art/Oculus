# The deed of gift form's own wording

Everything a donor reads on the online deed of gift form that isn't the organization's own template: buttons, hints, problems and the thank-you pages (T-089); and the paper form's heading over the organization's countersignature, "Accepted for the organization" (`acceptedForOrganization`, S-128). Each translation is read by a fluent speaker and approved by John before a public form uses it; until then the form's own wording stays English.

This file is written from `packages/api/src/deed-form-words.ts` (run `OCULUS_WRITE_WORDING_SHEET=1 npx vitest run packages/api/src/deed-form-words.test.ts` after changing the table). Words in [square brackets] or {curly brackets} are filled in on the page: an organization's name, a question, a file's name, a number.

To read a draft on a test install, start it with `OCULUS_DEED_FORM_DRAFT_WORDING=on` and open a form whose template is in that language. To approve a language, add it to `APPROVED_WORDINGS` in that file and change its status below.

## Spanish (`es`)

Status: draft, not yet approved; not shown on public forms.

| Where | English | Translation |
| --- | --- | --- |
| `skip` | Skip to the main content | Ir al contenido principal |
| `poweredBy` | Powered by Oculus | Funciona con Oculus |
| `required` | (required) | (obligatorio) |
| `onlyIf` | Only if your answer to “[question]” is [options]. | Solo si su respuesta a «[question]» es [options]. |
| `onlyIfNot` | Only if your answer to “[question]” isn't [options]. | Solo si su respuesta a «[question]» no es [options]. |
| `questionAbove` | the question above | la pregunta anterior |
| `or` | or | o |
| `typeToSign` | Type your full name to sign. | Escriba su nombre completo para firmar. |
| `filesWithoutScript` | Photos and files can't be added without JavaScript: send them to [organization] separately. | No se pueden agregar fotos ni archivos sin JavaScript: envíelos por separado a [organization]. |
| `columns.description` | Description | Descripción |
| `columns.format` | Format | Formato |
| `columns.quantity` | How many | Cantidad |
| `columns.date` | Approximate date | Fecha aproximada |
| `columns.condition` | Condition | Estado |
| `columns.notes` | Notes | Notas |
| `cell` | [column], row 3 | [column], fila 3 |
| `languages` | Language | Idioma |
| `anotherLook` | Some answers need another look before this can be signed. | Algunas respuestas deben revisarse antes de poder firmar. |
| `leaveEmpty` | Leave this empty | Deje esto vacío |
| `send` | Sign and send | Firmar y enviar |
| `thankYou` | Thank you | Gracias |
| `received` | [organization] received your signed [title] on [day] at [time] (UTC). | [organization] recibió su documento firmado «[title]» el [day] a las [time] (UTC). |
| `keepReference` | Keep this reference: | Guarde esta referencia: |
| `staffWillReview` | Staff will review your gift and contact you. | El personal revisará su donación y se comunicará con usted. |
| `receivedForm` | [organization] received your signed form. | [organization] recibió su formulario firmado. |
| `handBack` | Please hand this tablet back to a member of staff. | Por favor, devuelva esta tableta a un miembro del personal. |
| `acceptedForOrganization` | Accepted for the organization | Aceptado en nombre de la organización |
| `notSent` | This form couldn't be sent. Try again. | No se pudo enviar este formulario. Inténtelo de nuevo. |
| `readFirst` | Please read the form before signing it, then send it again. | Por favor, lea el formulario antes de firmarlo y luego envíelo de nuevo. |
| `openedTooLongAgo` | This form was opened too long ago, or on another page. Check your answers and send it again. | Este formulario se abrió hace demasiado tiempo, o en otra página. Revise sus respuestas y envíelo de nuevo. |
| `tooManyForms` | Too many forms have been sent from here. Please contact [organization] instead. | Se han enviado demasiados formularios desde aquí. Por favor, comuníquese con [organization]. |
| `needsAnswer` | "[question]" needs an answer. | «[question]» necesita una respuesta. |
| `mustAgree` | "[statement]" must be agreed to. | Debe aceptar «[statement]». |
| `script.padLabel` | Signature drawing area. Draw your signature here, or type your name below. | Área para dibujar la firma. Dibuje su firma aquí, o escriba su nombre abajo. |
| `script.clear` | Clear the drawing | Borrar el dibujo |
| `script.drawOrType` | Draw your signature above, or type your full name to sign. | Dibuje su firma arriba, o escriba su nombre completo para firmar. |
| `script.step` | Step {n} of {of}: {title} | Paso {n} de {of}: {title} |
| `script.back` | Back | Atrás |
| `script.next` | Next | Siguiente |
| `script.filesHint` | Photos (JPEG, PNG, HEIC and others), PDFs or a plain-text list of files; up to 25 MB each and 20 in all. Each file is sent as soon as you choose it. | Fotos (JPEG, PNG, HEIC y otros), archivos PDF o una lista de archivos en texto sin formato; hasta 25 MB cada uno y 20 en total. Cada archivo se envía en cuanto usted lo elige. |
| `script.remove` | Remove | Quitar |
| `script.removeNamed` | Remove {name} | Quitar {name} |
| `script.removed` | Removed. | Quitado. |
| `script.notRemoved` | That file couldn't be removed. | No se pudo quitar ese archivo. |
| `script.notRemovedConnection` | That file couldn't be removed. Check your connection. | No se pudo quitar ese archivo. Revise su conexión. |
| `script.tooLarge` | {name} is larger than 25 MB, so it can't be sent here. | {name} pesa más de 25 MB, así que no se puede enviar aquí. |
| `script.sending` | Sending {name}… | Enviando {name}… |
| `script.notSentWhy` | it couldn't be sent. | no se pudo enviar. |
| `script.sent` | {name} was sent. | {name} se envió. |
| `script.notSentConnection` | {name} couldn't be sent. Check your connection and choose it again. | {name} no se pudo enviar. Revise su conexión y elíjalo de nuevo. |
| `script.wait` | Please wait until the files have been sent, then send the form. | Espere a que se envíen los archivos y luego envíe el formulario. |
| `problems.invalid_text` | (core's own sentence) | Este texto es demasiado largo, está vacío o tiene caracteres que no se aceptan. |
| `problems.invalid_email` | (core's own sentence) | Escriba una dirección de correo electrónico, como nombre@ejemplo.org. |
| `problems.invalid_phone` | (core's own sentence) | Escriba un número de teléfono, con su código de área. |
| `problems.invalid_date` | (core's own sentence) | Escriba una fecha válida. |
| `problems.not_a_choice` | (core's own sentence) | Elija entre las opciones. |
| `problems.invalid_agreement` | (core's own sentence) | Marque la casilla, o déjela sin marcar. |
| `problems.invalid_rows` | (core's own sentence) | Esta lista tiene demasiadas filas o no se pudo leer. |
| `problems.row_needs_description` | (core's own sentence) | Cada fila necesita una descripción. |
| `problems.invalid_files` | (core's own sentence) | Hay demasiados archivos, o alguno está repetido. |
| `problems.invalid_signature` | (core's own sentence) | No se pudo leer la firma. Dibújela de nuevo o escriba su nombre. |
| `problems.empty_signature` | (core's own sentence) | Dibuje su firma, o escriba su nombre. |
| `problems.hidden_block` | (core's own sentence) | Esta pregunta no corresponde a las respuestas dadas, así que no puede contestarse. |
| `problems.unknown_block` | (core's own sentence) | Este formulario no tiene esa pregunta. |
| `problems.unknown_file` | (core's own sentence) | Un archivo enviado con este formulario venció o fue retirado. Envíelo de nuevo. |
| `problems.link_closed` | (core's own sentence) | Este enlace ya se usó, venció o fue retirado. Pida uno nuevo a la organización. |
| `problems.no_signature_consent` | (core's own sentence) | Este formulario no se puede firmar en línea. |
| `problems.paper_only` | (core's own sentence) | Este formulario es para firmar en papel. |
| `problems.unknown_deed_template` | (core's own sentence) | Este formulario no se ofrece aquí. |
| `fileProblems.files_unavailable` | (core's own sentence) | Aquí no se pueden recibir archivos. Por favor, envíelos por separado a la organización. |
| `fileProblems.form_expired` | (core's own sentence) | Este formulario se abrió hace demasiado tiempo. Vuelva a cargar la página y agregue los archivos de nuevo. |
| `fileProblems.too_many_sends` | (core's own sentence) | Se han enviado demasiados archivos desde aquí. Por favor, envíe el resto por separado. |
| `fileProblems.empty_file` | (core's own sentence) | El archivo está vacío. |
| `fileProblems.no_room` | (core's own sentence) | No se pueden recibir archivos en este momento. Por favor, envíelos por separado a la organización. |
| `fileProblems.file_too_large` | (core's own sentence) | Cada archivo puede tener 25 MB como máximo. |
| `fileProblems.too_large_to_scan` | (core's own sentence) | Este archivo es demasiado grande para recibirlo aquí. |
| `fileProblems.too_many_files` | (core's own sentence) | Este formulario ya tiene el máximo de archivos. |
| `fileProblems.form_files_too_large` | (core's own sentence) | Los archivos de este formulario ocupan demasiado en total. |
| `fileProblems.file_type_not_accepted` | (core's own sentence) | Solo se aceptan fotos, archivos PDF y texto sin formato. |
| `fileProblems.unknown_file` | (core's own sentence) | Ese archivo ya no está aquí. |
