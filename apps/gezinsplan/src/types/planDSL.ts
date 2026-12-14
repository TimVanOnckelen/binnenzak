import qrcode from "qrcode-generator";
import { allTranslations, t } from "../i18n";
import type { FamilyPlan, LifeAspect, Detail, DetailSection } from "../types";

/** Een waarde veilig in een HTML-attribuut zetten: de sanitizer is niet de enige verdediging (ADR-0001). */
const escapeAttr = (v: string): string =>
  v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export interface DSLParseError {
  line: number;
  message: string;
}

/**
 * DSL Format Example:
 * # Jongere: John Doe
 *
 * ## School/Werk (#FF6B6B)
 * - Studeert **informatica** en *programmeren*
 * - ![Code](https://voorbeeld.example/code.jpg)
 *
 * ### Vakken (#FF8C8C)
 * - Wiskunde: zeer goed
 * - Frans: moet verbeteren
 *
 * ## Gezin (#4ECDC4)
 * - Woont thuis met ouders
 * - Heeft een zus
 */

function markdownToHtml(text: string): string {
  let html = text;

  // Images: ![alt](url)
  // No inline style: the CSP (style-src 'self', #2) blocks style attributes, and the
  // sanitizer drops them on <img> anyway. The layout lives in app.css (.pv-html img, .rt img).
  html = html.replace(
    /!\[([^\]]*)\]\(([^)]+)\)/g,
    '<img src="$2" alt="$1" />',
  );

  // Bold: **text** or __text__
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/__([^_]+)__/g, "<strong>$1</strong>");

  // Italic: *text* or _text_
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(/_([^_]+)_/g, "<em>$1</em>");

  return html;
}

function isSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c.trim()));
}

function extractImages(
  html: string,
): { text: string; images: { alt: string; src: string }[] } {
  const images: { alt: string; src: string }[] = [];
  const text = html.replace(/<img\b[^>]*>/gi, (match) => {
    const srcMatch = match.match(/src="([^"]*)"/i);
    const altMatch = match.match(/alt="([^"]*)"/i);
    if (srcMatch) {
      images.push({ alt: altMatch ? altMatch[1] : "", src: srcMatch[1] });
    }
    return "";
  });
  return { text, images };
}

function extractTables(
  html: string,
): { text: string; tables: { cells: string[]; isHeader: boolean }[][] } {
  const tables: { cells: string[]; isHeader: boolean }[][] = [];
  const text = html.replace(
    /<table[^>]*>([\s\S]*?)<\/table>/gi,
    (_match, inner: string) => {
      const rows: { cells: string[]; isHeader: boolean }[] = [];
      const rowMatches = inner.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) || [];
      rowMatches.forEach((rowHtml) => {
        const cellMatches = rowHtml.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || [];
        const cells = cellMatches.map((cellHtml) =>
          cellHtml.replace(/<[^>]*>/g, "").trim(),
        );
        rows.push({ cells, isHeader: /<th\b/i.test(rowHtml) });
      });
      if (rows.length > 0) tables.push(rows);
      return "";
    },
  );
  return { text, tables };
}

/**
 * Alt-tekst van een QR-code (via t()). Bij het bewaren wordt ze herkend aan het voorvoegsel van
 * elke geregistreerde taal en aan de oude nl-BE-vorm, ook als het plan in een andere taal gemaakt werd.
 */
export const qrAlt = (text: string) => t("richText.qrAlt", { tekst: text });
const QR_ALT_LEGACY = /^QR-code:\s*(.+)$/;
const qrAltMatch = (alt: string) => {
  for (const sjabloon of allTranslations("richText.qrAlt", { tekst: "\u0000" })) {
    const prefix = sjabloon.split("\u0000")[0];
    if (prefix && alt.startsWith(prefix) && alt.length > prefix.length) return [alt, alt.slice(prefix.length).trim()];
  }
  return alt.match(QR_ALT_LEGACY);
};

/**
 * Bouwt de alt-tekst van een QR-code bij het tonen opnieuw op in de actieve taal. In het plan staat
 * de tekst van het moment van aanmaken (en dus de taal van toen); zo volgt ze een taalwissel.
 * Andere afbeeldingen blijven ongemoeid.
 */
export function localizeQrAlts(html: string): string {
  if (!html.includes("<img")) return html;
  const template = document.createElement("template");
  template.innerHTML = html;
  let changed = false;
  template.content.querySelectorAll("img[alt]").forEach((img) => {
    const match = qrAltMatch(img.getAttribute("alt") ?? "");
    if (!match) return;
    const alt = qrAlt(match[1]);
    if (alt !== img.getAttribute("alt")) {
      img.setAttribute("alt", alt);
      changed = true;
    }
  });
  return changed ? template.innerHTML : html;
}

function serializeDetail(detail: Detail): string {
  let dsl = "";
  const { text: withoutImages, images } = extractImages(detail.content);
  const { text: withoutTables, tables } = extractTables(withoutImages);
  const plainText = withoutTables.replace(/<[^>]*>/g, "").trim();

  const prefix = detail.startNewRow === false ? "->" : "-";
  dsl += `${prefix} ${plainText}\n`;

  images.forEach((image) => {
    const qrMatch = qrAltMatch(image.alt);
    if (qrMatch) {
      dsl += `  [qr: ${qrMatch[1]}]\n`;
    } else {
      dsl += `  ![${image.alt}](${image.src})\n`;
    }
  });

  tables.forEach((rows) => {
    rows.forEach((row) => {
      dsl += `  | ${row.cells.join(" | ")} |\n`;
      if (row.isHeader) {
        dsl += `  | ${row.cells.map(() => "---").join(" | ")} |\n`;
      }
    });
  });

  if (detail.sections && detail.sections.length > 0) {
    detail.sections.forEach((section: DetailSection) => {
      const sectionText = section.content.replace(/<[^>]*>/g, "").trim();
      dsl += `  * ${section.title}: ${sectionText}\n`;
    });
  }

  return dsl;
}

const COLOR_PALETTE = [
  "#FF6B6B",
  "#4ECDC4",
  "#45B7D1",
  "#FFA07A",
  "#98D8C8",
  "#F7DC6F",
  "#BB8FCE",
  "#85C1E2",
];

export function planToDSL(plan: FamilyPlan): string {
  let dsl = `# Jongere: ${plan.familyMember.name}\n\n`;

  plan.aspects.forEach((aspect: LifeAspect) => {
    dsl += `## ${aspect.title} (${aspect.color})\n`;
    aspect.details.forEach((detail: Detail) => {
      dsl += serializeDetail(detail);
    });

    // Add sub-aspects
    if (aspect.subAspects && aspect.subAspects.length > 0) {
      aspect.subAspects.forEach((subAspect: LifeAspect) => {
        dsl += `\n### ${subAspect.title} (${subAspect.color})\n`;
        subAspect.details.forEach((detail: Detail) => {
          dsl += serializeDetail(detail);
        });
      });
    }
    dsl += "\n";
  });

  return dsl;
}

export function dslToPlan(dsl: string): {
  plan: FamilyPlan;
  errors: DSLParseError[];
} {
  const errors: DSLParseError[] = [];
  const lines = dsl.split("\n");

  let memberName = "Jongere";
  const aspects: LifeAspect[] = [];
  let currentAspect: LifeAspect | null = null;
  let currentSubAspect: LifeAspect | null = null;
  let currentDetail: Detail | null = null;
  let currentTableRows: string[][] = [];

  let lineNumber = 0;

  const flushTable = () => {
    if (currentTableRows.length === 0) return;
    const rows = currentTableRows;
    currentTableRows = [];
    if (!currentDetail) return;

    let headerCells: string[] | null = null;
    let bodyRows = rows;
    if (rows.length > 1 && isSeparatorRow(rows[1])) {
      headerCells = rows[0];
      bodyRows = rows.slice(2);
    }

    let tableHtml = "<table>";
    if (headerCells) {
      tableHtml +=
        "<tr>" + headerCells.map((c) => `<th>${c}</th>`).join("") + "</tr>";
    }
    bodyRows.forEach((row) => {
      tableHtml += "<tr>" + row.map((c) => `<td>${c}</td>`).join("") + "</tr>";
    });
    tableHtml += "</table>";
    currentDetail.content += tableHtml;
  };

  for (const line of lines) {
    lineNumber++;
    const trimmed = line.trim();
    const indent = line.length - line.trimStart().length;

    // Skip empty lines and comments
    if (!trimmed || trimmed.startsWith("//")) {
      flushTable();
      continue;
    }

    // Parse table rows (indented with |)
    if (indent >= 2 && trimmed.startsWith("|") && trimmed.endsWith("|")) {
      const cells = trimmed
        .slice(1, -1)
        .split("|")
        .map((c) => c.trim());
      currentTableRows.push(cells);
      continue;
    }
    flushTable();

    // Parse standalone image line (indented) e.g. ![alt](src)
    const imgLineMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (indent >= 2 && imgLineMatch) {
      if (!currentDetail) {
        errors.push({
          line: lineNumber,
          message: "Afbeelding moet onder een detail staan",
        });
        continue;
      }
      currentDetail.content += markdownToHtml(trimmed);
      continue;
    }

    // Parse QR-code directive (indented) e.g. [qr: tekst of url]
    const qrLineMatch = trimmed.match(/^\[qr:\s*(.+)\]$/i);
    if (indent >= 2 && qrLineMatch) {
      if (!currentDetail) {
        errors.push({
          line: lineNumber,
          message: "QR-code moet onder een detail staan",
        });
        continue;
      }
      const qrText = qrLineMatch[1].trim();
      if (qrText) {
        const qr = qrcode(0, "M");
        qr.addData(qrText);
        qr.make();
        const src = qr.createDataURL(6, 4);
        currentDetail.content += `<img src="${escapeAttr(src)}" alt="${escapeAttr(qrAlt(qrText))}" />`;
      }
      continue;
    }

    // Parse member name
    if (trimmed.startsWith("# ")) {
      const parts = trimmed.slice(2).split(":");
      if (parts.length >= 2) {
        memberName = parts[1].trim();
      } else {
        memberName = parts[0].trim();
      }
      continue;
    }

    // Parse sub-aspect title and color (###)
    if (trimmed.startsWith("### ")) {
      if (currentSubAspect && currentAspect) {
        if (!currentAspect.subAspects) {
          currentAspect.subAspects = [];
        }
        currentAspect.subAspects.push(currentSubAspect);
      }

      if (!currentAspect) {
        errors.push({
          line: lineNumber,
          message: "Sub-facet moet onder een facet staan",
        });
        continue;
      }

      const content = trimmed.slice(4);
      const colorMatch = content.match(/\((#[0-9A-Fa-f]{6})\)/);
      const color = colorMatch
        ? colorMatch[1]
        : COLOR_PALETTE[(aspects.length + 1) % COLOR_PALETTE.length];
      const title = content.replace(/\s*\(#[0-9A-Fa-f]{6}\)\s*$/g, "").trim();

      if (!title) {
        errors.push({
          line: lineNumber,
          message: "Sub-facet naam mag niet leeg zijn",
        });
        continue;
      }

      currentSubAspect = {
        id: Date.now().toString() + Math.random(),
        title,
        color,
        details: [],
      };
      currentDetail = null;
      continue;
    }

    // Parse aspect title and color (##)
    if (trimmed.startsWith("## ")) {
      if (currentSubAspect && currentAspect) {
        if (!currentAspect.subAspects) {
          currentAspect.subAspects = [];
        }
        currentAspect.subAspects.push(currentSubAspect);
      }

      if (currentAspect) {
        aspects.push(currentAspect);
      }

      const content = trimmed.slice(3);
      const colorMatch = content.match(/\((#[0-9A-Fa-f]{6})\)/);
      const color = colorMatch
        ? colorMatch[1]
        : COLOR_PALETTE[aspects.length % COLOR_PALETTE.length];
      const title = content.replace(/\s*\(#[0-9A-Fa-f]{6}\)\s*$/g, "").trim();

      if (!title) {
        errors.push({
          line: lineNumber,
          message: "Facet naam mag niet leeg zijn",
        });
        continue;
      }

      currentAspect = {
        id: Date.now().toString() + Math.random(),
        title,
        color,
        details: [],
      };
      currentSubAspect = null;
      currentDetail = null;
      continue;
    }

    // Parse details (top-level). "-> " joins the same horizontal row as the
    // previous detail instead of starting a new (vertically stacked) row.
    if ((trimmed.startsWith("- ") || trimmed.startsWith("-> ")) && indent < 2) {
      const targetAspect = currentSubAspect || currentAspect;
      if (!targetAspect) {
        errors.push({
          line: lineNumber,
          message: "Detail moet onder een facet of sub-facet staan",
        });
        continue;
      }

      const sameRow = trimmed.startsWith("-> ");
      const detailText = trimmed.slice(sameRow ? 3 : 2).trim();
      currentDetail = {
        id: Date.now().toString() + Math.random(),
        content: detailText ? markdownToHtml(detailText) : "",
        sections: [],
        ...(sameRow ? { startNewRow: false } : {}),
      };
      targetAspect.details.push(currentDetail);
      continue;
    }

    // Parse sections (indented with *)
    if (trimmed.startsWith("* ") && indent >= 2) {
      if (!currentDetail) {
        errors.push({
          line: lineNumber,
          message: "Sectie moet onder een detail staan",
        });
        continue;
      }

      const sectionContent = trimmed.slice(2).trim();
      const colonIndex = sectionContent.indexOf(":");

      if (colonIndex > -1) {
        const sectionTitle = sectionContent.substring(0, colonIndex).trim();
        const sectionText = sectionContent.substring(colonIndex + 1).trim();

        if (sectionTitle && sectionText) {
          const htmlSection = markdownToHtml(sectionText);
          if (!currentDetail.sections) {
            currentDetail.sections = [];
          }
          currentDetail.sections.push({
            id: Date.now().toString() + Math.random(),
            title: sectionTitle,
            content: htmlSection,
          });
        }
      } else {
        errors.push({
          line: lineNumber,
          message: "Sectie moet format hebben: * Titel: inhoud",
        });
      }
      continue;
    }

    // Warn about unrecognized syntax
    if (trimmed && !trimmed.startsWith("#")) {
      errors.push({
        line: lineNumber,
        message: `Onbekende syntax: "${trimmed.slice(0, 30)}..."`,
      });
    }
  }

  flushTable();

  if (currentSubAspect && currentAspect) {
    if (!currentAspect.subAspects) {
      currentAspect.subAspects = [];
    }
    currentAspect.subAspects.push(currentSubAspect);
  }

  if (currentAspect) {
    aspects.push(currentAspect);
  }

  const plan: FamilyPlan = {
    id: Date.now().toString(),
    familyMember: {
      id: "member-1",
      name: memberName,
      photo: "",
    },
    aspects,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  return { plan, errors };
}

export const DSL_KEYWORDS = [
  { label: "# Jongere:", insertText: "# Jongere: ", kind: "Keyword" },
  {
    label: "## Facet (color)",
    insertText: "## ${1:Facetnaam} (${2:#FF6B6B})",
    kind: "Keyword",
  },
  { label: "- Detail", insertText: "- ${1:Detail}", kind: "Keyword" },
  {
    label: "-> Detail (zelfde rij)",
    insertText: "-> ${1:Detail}",
    kind: "Keyword",
  },
  {
    label: "  ![alt](url) afbeelding",
    insertText: "  ![${1:alt}](${2:url})",
    kind: "Keyword",
  },
  {
    label: "  [qr: tekst] QR-code",
    insertText: "  [qr: ${1:tekst of URL}]",
    kind: "Keyword",
  },
  {
    label: "  | kolom | kolom | tabel",
    insertText:
      "  | ${1:Kolom1} | ${2:Kolom2} |\n  | --- | --- |\n  | ${3:Cel1} | ${4:Cel2} |",
    kind: "Keyword",
  },
];

export const DSL_DOCUMENTATION = `
# Gezinsplan DSL Syntaxis

## Jongere naam
\`\`\`
# Jongere: Voornaam
\`\`\`

## Facet (aspect) met kleur
\`\`\`
## Facetnaam (kleurcode)
\`\`\`
Beschikbare kleuren: #FF6B6B, #4ECDC4, #45B7D1, #FFA07A, #98D8C8, #F7DC6F, #BB8FCE, #85C1E2

Sub-facetten (### Facetnaam (kleurcode)) hebben hun eigen, apart instelbare kleur.

## Details
\`\`\`
- Detail tekst
- Volgende detail
\`\`\`
Elk detail (\`- \`) start standaard een nieuwe rij (verticaal gestapeld).

## Details naast elkaar (horizontaal)
Gebruik \`-> \` in plaats van \`- \` om een detail op dezelfde rij te plaatsen
als het vorige detail. Zo combineer je horizontale en verticale layout:
\`\`\`
- Bovenste rij (alleen)
- Linkerkolom
-> Rechterkolom
- Onderste rij (alleen)
\`\`\`
Hier vormen "Linkerkolom" en "Rechterkolom" samen één horizontale rij,
terwijl de andere details elk hun eigen rij krijgen.

## Afbeelding toevoegen aan een detail
Een aparte, ingesprongen regel met markdown afbeeldingsyntax:
\`\`\`
- Hoofdtitel van detail
  ![alt tekst](url of data-url)
\`\`\`

## QR-code toevoegen aan een detail
\`\`\`
- Hoofdtitel van detail
  [qr: https://voorbeeld.example]
\`\`\`
De QR-code wordt automatisch gegenereerd zodra je de code toepast.

## Tabel toevoegen aan een detail
\`\`\`
- Hoofdtitel van detail
  | Kolom 1 | Kolom 2 |
  | --- | --- |
  | Cel A | Cel B |
  | Cel C | Cel D |
\`\`\`
De \`| --- | --- |\` regel is optioneel en maakt van de rij erboven een kopregel.

## Sections (within a detail)
Details kunnen subsecties hebben die horizontaal naast elkaar worden weergegeven:
\`\`\`
- Hoofdtitel van detail
  * Sectie 1: beschrijving van sectie 1
  * Sectie 2: beschrijving van sectie 2
  * Sectie 3: beschrijving van sectie 3
\`\`\`

## Volledig voorbeeld
\`\`\`
# Jongere: Jan Jansen

## School (#FF6B6B)
- Huide situatie
  * Niveau: VMBO
  * School: XYZ College
  * Jaar: 3
- Sterke punten
  * Wiskunde: uitstekend
  * Handigheid: goed
  * Motoriek: goed

### Vakken (#FF8C8C)
- Rooster
  | Dag | Vak |
  | --- | --- |
  | Maandag | Wiskunde |
  | Dinsdag | Frans |

## Vrienden (#4ECDC4)
- Vriendschapsgroep
  * Aantal: 5 vrienden
  * Sinds: vorig jaar
  * Frequentie: dagelijks contact

## Gezin (#45B7D1)
- Woont samen met ouders
  * Vader: werkzaam bij bedrijf
  * Moeder: lerares
  * Broer: 8 jaar oud
- Contactkaart
  [qr: https://voorbeeld.example/contact]
\`\`\`
`;
