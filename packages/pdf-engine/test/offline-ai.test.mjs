import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const engine = require('../src');

function buildRichAcademicSamplePages() {
  return [
    {
      pageNumber: 1,
      pdfWidth: 612,
      pdfHeight: 792,
      imageCount: 1,
      runs: [
        { id: 'r1', text: 'Chapter 1 Introduction to Photosynthesis', xPdf: 50, yPdf: 730, widthPdf: 300, heightPdf: 18, fontSizePdf: 18, bold: true },
        { id: 'r2', text: '1.1 Core Concepts', xPdf: 50, yPdf: 695, widthPdf: 160, heightPdf: 14, fontSizePdf: 14, bold: true },
        { id: 'r3', text: 'Photosynthesis is defined as the cellular process converting sunlight into chemical energy.', xPdf: 50, yPdf: 670, widthPdf: 480, heightPdf: 12, fontSizePdf: 11 },
        { id: 'r4', text: '6CO2 + 6H2O = C6H12O6 + 6O2 (1)', xPdf: 50, yPdf: 645, widthPdf: 260, heightPdf: 12, fontSizePdf: 11 },
        { id: 'r5', text: 'Because chlorophyll absorbs red and blue wavelengths, green light is reflected cleanly.', xPdf: 50, yPdf: 615, widthPdf: 460, heightPdf: 12, fontSizePdf: 11 },
        { id: 'r6', text: 'Figure 1 Architecture of Chloroplast Thylakoid', xPdf: 50, yPdf: 575, widthPdf: 260, heightPdf: 11, fontSizePdf: 11, italic: true },
      ],
    },
    {
      pageNumber: 2,
      pdfWidth: 612,
      pdfHeight: 792,
      imageCount: 0,
      runs: [
        { id: 'p2r1', text: 'Chapter 2 Quantitative Measurements', xPdf: 50, yPdf: 730, widthPdf: 280, heightPdf: 18, fontSizePdf: 18, bold: true },
        { id: 'p2r2', text: 'Table 1 Yield Comparison Across Light Levels', xPdf: 50, yPdf: 695, widthPdf: 260, heightPdf: 12, fontSizePdf: 11, bold: true },
        { id: 'p2r3a', text: 'Condition', xPdf: 50, yPdf: 675, widthPdf: 60, heightPdf: 11, fontSizePdf: 11, bold: true },
        { id: 'p2r3b', text: 'Efficiency', xPdf: 220, yPdf: 675, widthPdf: 60, heightPdf: 11, fontSizePdf: 11, bold: true },
        { id: 'p2r4a', text: 'Optimal Light', xPdf: 50, yPdf: 655, widthPdf: 80, heightPdf: 11, fontSizePdf: 11 },
        { id: 'p2r4b', text: '84.5%', xPdf: 220, yPdf: 655, widthPdf: 45, heightPdf: 11, fontSizePdf: 11 },
        { id: 'p2r5', text: 'Global crops produced $1,480.00 million equivalent biomass in 2024 with 92% efficiency under test trials.', xPdf: 50, yPdf: 620, widthPdf: 500, heightPdf: 12, fontSizePdf: 11 },
        { id: 'p2r6', text: 'Global crops produced $1,480.00 million equivalent biomass in 2024 with 92% efficiency under test trials.', xPdf: 50, yPdf: 590, widthPdf: 500, heightPdf: 12, fontSizePdf: 11 },
      ],
    },
  ];
}

test('buildDocumentModel detects chapters, topics, tables, figures, definitions, and formulas', () => {
  const model = engine.buildDocumentModel(buildRichAcademicSamplePages());
  assert.equal(model.stats.pageCount, 2);
  assert.ok(model.structure.chapters.length >= 2);
  assert.equal(model.structure.chapters[0].title, 'Chapter 1 Introduction to Photosynthesis');
  assert.equal(model.structure.chapters[1].startPage, 2);
  assert.ok(model.structure.topics.some((t) => t.title.includes('1.1 Core Concepts')));
  assert.ok(model.structure.tables.length >= 1, 'Should detect Table 1 & tabular columns');
  assert.ok(model.structure.figures.length >= 1, 'Should detect embedded figure/diagram on Page 1');
  assert.ok(model.structure.definitions.some((d) => d.definition.includes('Photosynthesis is defined as')));
  assert.ok(model.structure.formulas.some((f) => f.text.includes('6CO2 + 6H2O')));
});

test('generateAiNotes creates chapter, topic, concepts, facts-formulas, revision, and detailed notes with [Page X] citations', () => {
  const model = engine.buildDocumentModel(buildRichAcademicSamplePages());
  for (const mode of ['chapters', 'topics', 'concepts', 'facts-formulas', 'revision', 'detailed']) {
    const notes = engine.generateAiNotes(model, { mode });
    assert.ok(notes.sections.length >= 1, `Mode ${mode} must produce sections`);
    assert.ok(notes.markdownText.includes('[Page 1]') || notes.markdownText.includes('[Page 2]'), `Mode ${mode} should cite pages`);
  }
});

test('generateIntelligentSummary handles all 8 summary modes cleanly and deduplicates repeated lines', () => {
  const model = engine.buildDocumentModel(buildRichAcademicSamplePages());
  const entire = engine.generateIntelligentSummary(model, { mode: 'entire' });
  const occurrences = (entire.summaryText.match(/\$1,480\.00/g) || []).length;
  assert.ok(occurrences <= 1, 'Duplicate sentences must be deduplicated cleanly');

  for (const mode of ['entire', 'chapters', 'page', 'selected-text', 'topics', 'executive', 'revision', 'detailed']) {
    const res = engine.generateIntelligentSummary(model, {
      mode,
      targetPage: 2,
      selectedText: 'Photosynthesis is defined as the cellular process converting sunlight into chemical energy. Chloroplasts absorb light.',
    });
    assert.ok(res.summaryText.length > 20, `Summary mode ${mode} must return text`);
  }
});

test('detectAutoHighlights maps all 5 customizable categories directly to exact PDF page coordinates', () => {
  const model = engine.buildDocumentModel(buildRichAcademicSamplePages());
  const hls = engine.detectAutoHighlights(model, {
    categories: { concepts: true, definitions: true, facts: true, stats: true, formulas: true },
    colors: { formulas: '#ff6600' },
  });
  assert.ok(hls.length >= 3);
  const formulaHl = hls.find((h) => h.aiCategory === 'formulas');
  assert.ok(formulaHl, 'Formula highlight must be detected');
  assert.equal(formulaHl.color, '#ff6600');
  assert.equal(formulaHl.pageNumber, 1);
  assert.ok(formulaHl.xRatio >= 0 && formulaHl.widthRatio > 0.05 && formulaHl.pdfWidth > 10);

  const defHl = hls.find((h) => h.aiCategory === 'definitions');
  assert.ok(defHl && defHl.color === engine.DEFAULT_HIGHLIGHT_CATEGORIES.definitions.color);
});

test('explainTextOffline separates stated document content from clarifying notes across all 8 explanation modes + Q&A anti-hallucination', () => {
  const model = engine.buildDocumentModel(buildRichAcademicSamplePages());
  for (const mode of ['simple', 'detailed', 'practical', 'beginner', 'real-world', 'terminology', 'translate', 'revision-points']) {
    const res = engine.explainTextOffline(
      model,
      'Photosynthesis algorithm latency throughput and chlorophyll optical process.',
      mode,
      { targetLanguage: 'Hindi', pageNumber: 1 },
    );
    assert.ok(res.statedInDocument.length >= 1);
    assert.ok(res.explanatoryNotes.length >= 1);
    assert.ok(res.formattedText.includes('DIRECTLY STATED IN PDF'));
    assert.ok(res.formattedText.includes('EXPLANATION & CONTEXT'));
  }

  const ungroundedQa = engine.answerDocumentQuestionOffline(model, 'What is Jupiter orbital velocity?');
  assert.ok(ungroundedQa.answer.includes('refuses to invent'), 'Must refuse ungrounded external queries');

  const groundedQa = engine.answerDocumentQuestionOffline(model, 'What efficiency was achieved in 2024 trials?');
  assert.ok(groundedQa.answer.includes('[Page 2]'));
});
