import type { FamilyPlan, LifeAspect, Detail, DetailSection } from "../types";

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
 * - ![Code](https://example.com/code.jpg)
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
  html = html.replace(
    /!\[([^\]]*)\]\(([^)]+)\)/g,
    '<img src="$2" alt="$1" style="max-width: 100%; height: auto; border-radius: 4px; margin: 8px 0;" />',
  );

  // Bold: **text** or __text__
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/__([^_]+)__/g, "<strong>$1</strong>");

  // Italic: *text* or _text_
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(/_([^_]+)_/g, "<em>$1</em>");

  return html;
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
      // Strip HTML tags for DSL
      const plainText = detail.content.replace(/<[^>]*>/g, "").trim();
      dsl += `- ${plainText}\n`;

      // Add sections if they exist
      if (detail.sections && detail.sections.length > 0) {
        detail.sections.forEach((section: DetailSection) => {
          const sectionText = section.content.replace(/<[^>]*>/g, "").trim();
          dsl += `  * ${section.title}: ${sectionText}\n`;
        });
      }
    });

    // Add sub-aspects
    if (aspect.subAspects && aspect.subAspects.length > 0) {
      aspect.subAspects.forEach((subAspect: LifeAspect) => {
        dsl += `\n### ${subAspect.title} (${subAspect.color})\n`;
        subAspect.details.forEach((detail: Detail) => {
          const plainText = detail.content.replace(/<[^>]*>/g, "").trim();
          dsl += `- ${plainText}\n`;
          if (detail.sections && detail.sections.length > 0) {
            detail.sections.forEach((section: DetailSection) => {
              const sectionText = section.content
                .replace(/<[^>]*>/g, "")
                .trim();
              dsl += `  * ${section.title}: ${sectionText}\n`;
            });
          }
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

  let lineNumber = 0;

  for (const line of lines) {
    lineNumber++;
    const trimmed = line.trim();
    const indent = line.length - line.trimStart().length;

    // Skip empty lines and comments
    if (!trimmed || trimmed.startsWith("//")) continue;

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

    // Parse details (top-level)
    if (trimmed.startsWith("- ") && indent < 2) {
      const targetAspect = currentSubAspect || currentAspect;
      if (!targetAspect) {
        errors.push({
          line: lineNumber,
          message: "Detail moet onder een facet of sub-facet staan",
        });
        continue;
      }

      const detailText = trimmed.slice(2).trim();
      if (detailText) {
        const htmlDetail = markdownToHtml(detailText);
        currentDetail = {
          id: Date.now().toString() + Math.random(),
          content: htmlDetail,
          sections: [],
        };
        targetAspect.details.push(currentDetail);
      }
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

## Details
\`\`\`
- Detail tekst
- Volgende detail
\`\`\`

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
\`\`\`
`;
