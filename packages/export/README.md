# @binnenzak/export

PDF-, PNG-, SVG- en DOCX-export, client-side.

PDF-schrijver en papierinstelling (#173): `dossierPdf`, `pdfWriter`, `sheetToPdf`, `pageRule`. Geen netwerkcode en geen dependencies. Afgedwongen door het netwerkverbod in `eslint.config.js` en door `src/geenNetwerk.test.ts`; de privacy-guard ziet alleen externe hostnamen.
