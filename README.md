# odt-privacy-pdf-audit

Zero-dependency Node.js CLI to audit LibreOffice / OpenDocument Text (`.odt`) files for hidden tracked changes (`<text:changed-region>`), review comments (`<office:annotation>`), creator metadata, and external remote links locally before converting to PDF.

## Usage

```bash
node cli.mjs draft-agreement.odt
node cli.mjs draft-agreement.odt --json
```

## Browser-Based Offline ODT to PDF Converter

Need to convert confidential OpenDocument `.odt` files into clean vector PDFs directly in your browser without LibreOffice or cloud uploads?

Use PDFFields offline at [https://www.pdffields.com/odt-to-pdf](https://www.pdffields.com/odt-to-pdf).

## License

MIT
