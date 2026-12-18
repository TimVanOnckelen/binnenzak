// @binnenzak/export: PDF-schrijver voor het dossier en de papierinstelling bij het afdrukken (#173).
// Alles draait in de browser en in het geheugen: geen netwerkcode (ADR-0001).
export { applyPageRule, pageRuleCss, type PageOrientation, type PageSize } from './pageRule'
export {
  authorsLine,
  buildDossierPdf,
  buildDossierPdfPages,
  contentArea,
  cleanAuthors,
  dossierTransform,
  editAuthors,
  footerLayout,
  footerOps,
  FOOTER_SIZE,
  textWidth,
  wrapText,
  type DossierInfo,
  type DossierPdfOptions,
} from './dossierPdf'
export { buildPdf, encodeWinAnsi, replacedCharacters, toWinAnsi, type Op, type PdfPage } from './pdfWriter'
export { fitSheet, MIN_READABLE_PT, sheetOps, smallestTextSize, type Transform } from './sheetToPdf'
export { linkPath, SUB_INDENT, type Box, type Frame, type Layout, type Link } from './linkPath'
export { configureExportTexts, exportNlBE, type ExportTexts } from './exportTexts'
