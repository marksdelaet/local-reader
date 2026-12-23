import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import iconv from 'iconv-lite';
import {
  AlignmentType,
  Document,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'fixtures');
mkdirSync(outDir, { recursive: true });

// ── Markdown ────────────────────────────────────────────────────────────

const markdown = `---
title: "Заметки о внимательном чтении"
---

# Заметки о внимательном чтении

Чтение — это не скорость, а глубина. Хороший текст не торопит: он даёт мысли осесть, а глазу — вернуться к важному месту.

## Часть I. Как устроен текст

### Абзац как единица внимания

Каждый абзац держит одну мысль. Если мыслей больше, абзац разваливается на несколько. В этом есть **простая арифметика внимания**: одна мысль — один абзац.

Здесь встречаются *курсив*, **полужирный набор**, \`моноширинный фрагмент\` и [внешняя ссылка](https://example.com) — её удобно открыть в новой вкладке.

> Читатель не обязан дочитывать то, что не заслуживает внимания. Но он должен иметь возможность легко вернуться к тому, что заслуживает.

### Абзац как единица внимания

Этот заголовок намеренно повторяет предыдущий. У каждого заголовка должен быть собственный уникальный якорь, даже если названия совпадают.

## Часть II. Инструменты

### Оглавление

Оглавление — это карта, а не украшение. По ней видно, где начинается новая часть и куда хочется вернуться.

\`\`\`js
// # Эта строка внутри блока кода не должна попадать в оглавление
const внимание = (текст) => текст.trim().split(/\\s+/).length;
console.log(внимание('слово ещё слово'));
\`\`\`

### Таблица форматов

| Формат | Что внутри | Оглавление |
| --- | --- | --- |
| PDF | Страницы и закладки | Из закладок PDF |
| DOCX | Абзацы и стили | Из стилей заголовков |
| Markdown | Заголовки и разметка | Из заголовков |
| TXT | Только текст | По явным главам |

### Поиск по файлу

Поиск должен находить слова, даже если они разорваны разметкой: сло**во** остаётся словом. Попробуйте найти «внимание» или «слово».

- Поиск не зависит от регистра.
- Буквы «е» и «ё» считаются взаимозаменяемыми: ещё и еще.
- Пробелы и переносы строк не мешают совпадению.

1. Нажмите на кнопку поиска в правом нижнем углу.
2. Введите запрос.
3. Переходите по совпадениям клавишами Enter и Shift+Enter.

### Заключение

Внимательное чтение начинается с удобного места. Пусть таким местом будет этот текст.

---

*Конец заметок.*
`;

writeFileSync(resolve(outDir, 'sample.md'), markdown, 'utf8');

// ── TXT ─────────────────────────────────────────────────────────────────

const plainText = `ЧАСТЬ ПЕРВАЯ. ВНИМАНИЕ

Глава 1. Начало

Внимание — редкий ресурс. Мы тратим его на десятки мелочей и удивляемся, почему к вечеру не остаётся сил на главное.

Эта книга о внимательном чтении. Она не требует спешить: каждая глава занимает несколько минут, а возвращаться к ней можно сколько угодно раз.

Глава 2. Продолжение

Когда текст выстроен ясно, читатель не спотыкается о формулировки. Он следует за мыслью и замечает детали.

Внимание к деталям отличает чтение от просмотра. Проверьте, как поиск находит слово «внимание» в разных абзацах.

ЧАСТЬ ВТОРАЯ. ПРАКТИКА

Глава 3. Упражнения

Попробуйте прочитать один абзац дважды. В первый раз — быстро. Во второй — медленно, замечая ритм и паузы.

Глава 4. Итоги

Оглавление помогает видеть целое, а поиск — быстро возвращаться к нужному месту. Вместе они делают чтение спокойнее.

Конец.
`;
writeFileSync(resolve(outDir, 'sample.txt'), plainText, 'utf8');
writeFileSync(resolve(outDir, 'sample-1251.txt'), iconv.encode(plainText, 'windows-1251'));
writeFileSync(
  resolve(outDir, 'plain.txt'),
  'Простой текст без глав и заголовков.\n\nЗдесь есть только несколько абзацев для проверки читалки.\n',
  'utf8',
);

// ── DOCX ────────────────────────────────────────────────────────────────

function cell(text, bold = false) {
  return new TableCell({
    children: [
      new Paragraph({
        children: [new TextRun({ text, bold, font: 'Arial', size: 22 })],
      }),
    ],
  });
}

const docx = new Document({
  title: 'Устройство внимательного чтения',
  creator: 'Local Reader',
  description: 'Тестовый документ для проверки читалки',
  styles: {
    paragraphStyles: [
      {
        id: 'LeadHeading',
        name: 'Lead Heading',
        basedOn: 'Heading1',
        next: 'Normal',
        quickFormat: true,
        run: { color: '2F4A40', bold: true },
      },
      {
        id: 'CustomHeading2',
        name: 'Custom Heading 2',
        basedOn: 'Heading2',
        next: 'Normal',
        quickFormat: true,
        run: { color: '2F4A40', bold: true },
        paragraph: { outlineLevel: 1 },
      },
      {
        id: 'TOC1',
        name: 'toc 1',
        basedOn: 'Normal',
      },
    ],
  },
  numbering: {
    config: [
      {
        reference: 'steps',
        levels: [
          {
            level: 0,
            format: LevelFormat.DECIMAL,
            text: '%1.',
            alignment: AlignmentType.LEFT,
          },
        ],
      },
    ],
  },
  sections: [
    {
      children: [
        new Paragraph({
          text: 'Устройство внимательного чтения',
          heading: HeadingLevel.TITLE,
        }),
        new Paragraph({
          children: [new TextRun({ text: 'Практическое руководство', italics: true, color: '716B60' })],
        }),

        // Stale cached table of contents: must not be shown as body text.
        new Paragraph({ text: 'Оглавление (устаревшее)', style: 'TOC1' }),
        new Paragraph({ text: 'Введение .......... 2', style: 'TOC1' }),
        new Paragraph({ text: 'Поиск и навигация .......... 3', style: 'TOC1' }),
        new Paragraph({ text: 'Заключение .......... 4', style: 'TOC1' }),

        new Paragraph({ text: 'Введение', heading: HeadingLevel.HEADING_1 }),
        new Paragraph({
          children: [
            new TextRun('Внимательное чтение начинается с '),
            new TextRun({ text: 'удобного места', bold: true }),
            new TextRun('. Когда текст не спорит с читателем, мысль движется свободнее.'),
          ],
        }),
        new Paragraph({
          text: 'Этот документ проверяет сразу несколько вещей: заголовки, списки, таблицы, пользовательские стили и поиск по тексту.',
        }),

        new Paragraph({ text: 'Цели и принципы', heading: HeadingLevel.HEADING_2 }),
        new Paragraph({ text: 'Минимум лишнего: только текст, оглавление и поиск.', bullet: { level: 0 } }),
        new Paragraph({ text: 'Уважение к вниманию: спокойные цвета и ясная типографика.', bullet: { level: 0 } }),

        new Paragraph({ text: 'Пользовательский заголовок', style: 'LeadHeading' }),
        new Paragraph({
          text: 'Этот абзац оформлен стилем Lead Heading, который наследует параметры Heading 1. Он должен попасть в оглавление как раздел первого уровня.',
        }),

        new Paragraph({ text: 'Поиск и навигация', heading: HeadingLevel.HEADING_1 }),
        new Paragraph({
          text: 'Поиск по документу находит слова вроде «внимание» и «навигация» без учёта регистра. Оглавление ведёт к нужному разделу одним нажатием.',
        }),
        new Paragraph({ text: 'Поиск по документу', heading: HeadingLevel.HEADING_2 }),
        new Paragraph({
          text: 'Попробуйте найти слово «внимание»: оно встречается в этом абзаце несколько раз. Внимание к деталям — внимание к читателю.',
        }),
        new Paragraph({ text: 'Подсветка совпадений', heading: HeadingLevel.HEADING_3 }),
        new Paragraph({
          text: 'Все совпадения подсвечиваются, а текущее выделяется ярче. Переход между ними — Enter и Shift+Enter.',
        }),
        new Paragraph({ text: 'Особый раздел', style: 'CustomHeading2' }),
        new Paragraph({
          text: 'Стиль Custom Heading 2 основан на Heading 2 и задаёт уровень структуры явно. Он должен оказаться вложенным пунктом оглавления.',
        }),

        new Paragraph({ text: 'Заключение', heading: HeadingLevel.HEADING_1 }),
        new Paragraph({
          text: 'Хорошая читалка незаметна. Она просто убирает препятствия между читателем и текстом.',
        }),

        new Paragraph({ text: 'Сравнение форматов', heading: HeadingLevel.HEADING_2 }),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({ children: [cell('Формат', true), cell('Оглавление', true), cell('Поиск', true)] }),
            new TableRow({ children: [cell('PDF'), cell('Закладки'), cell('По страницам')] }),
            new TableRow({ children: [cell('DOCX'), cell('Стили заголовков'), cell('По абзацам')] }),
            new TableRow({ children: [cell('Markdown'), cell('Заголовки'), cell('По блокам')] }),
          ],
        }),

        new Paragraph({ text: 'Шаги для проверки', heading: HeadingLevel.HEADING_2 }),
        new Paragraph({ text: 'Откройте оглавление.', numbering: { reference: 'steps', level: 0 } }),
        new Paragraph({ text: 'Перейдите к разделу «Поиск и навигация».', numbering: { reference: 'steps', level: 0 } }),
        new Paragraph({ text: 'Найдите слово «внимание» и пролистайте совпадения.', numbering: { reference: 'steps', level: 0 } }),
      ],
    },
  ],
});

const docxBuffer = await Packer.toBuffer(docx);
writeFileSync(resolve(outDir, 'sample.docx'), docxBuffer);

// ── PDF ─────────────────────────────────────────────────────────────────

const fontCandidates = [
  '/System/Library/Fonts/Supplemental/Arial.ttf',
  '/Library/Fonts/Arial.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  resolve(root, 'node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'),
];
const fontPath = fontCandidates.find((candidate) => existsSync(candidate));
const hasCyrillicFont = fontPath && !fontPath.includes('pdfjs-dist');

function createPdf({ title, withOutline, pages }) {
  return new Promise((resolvePdf, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 64, bottom: 64, left: 60, right: 60 },
      bufferPages: true,
      info: { Title: title, Author: 'Local Reader' },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolvePdf(Buffer.concat(chunks)));
    doc.on('error', reject);

    if (fontPath) doc.registerFont('body', fontPath);
    const bodyFont = fontPath ? 'body' : 'Helvetica';

    const marks = [];
    pages.forEach((page, pageIndex) => {
      if (pageIndex > 0) doc.addPage();
      doc.font(bodyFont).fillColor('#1f1e1a');
      if (page.cover) {
        doc.moveDown(5);
        doc.fontSize(30).text(page.cover.title, { width: 475, lineGap: 2 });
        doc.moveDown(0.6);
        doc.fontSize(14).fillColor('#5f5a50').text(page.cover.subtitle, { width: 475 });
        doc.moveDown(2.5);
        doc.fontSize(11).fillColor('#716b60').text(page.cover.note, { width: 400, lineGap: 3 });
        return;
      }

      for (const block of page.blocks) {
        if (block.heading) {
          const top = doc.y;
          marks.push({ key: block.key, page: pageIndex, y: top });
          doc.moveDown(0.2);
          doc.fontSize(block.heading === 1 ? 20 : 15).fillColor('#2f4a40').text(block.text, { width: 475 });
          doc.moveDown(0.55);
          doc.font(bodyFont).fontSize(11.5).fillColor('#1f1e1a');
        } else {
          doc.fontSize(11.5).fillColor('#1f1e1a').text(block.text, { width: 475, lineGap: 4, align: 'left' });
          doc.moveDown(0.8);
        }
      }
    });

    if (withOutline) {
      const byKey = Object.fromEntries(marks.map((mark) => [mark.key, mark]));
      const add = (parent, titleText, key, expanded = false) => {
        const mark = byKey[key];
        if (!mark) return null;
        return parent.addItem(titleText, {
          pageNumber: mark.page,
          top: Math.max(0, mark.y),
          fit: false,
          expanded,
        });
      };
      const intro = add(doc.outline, 'Введение', 'intro', true);
      add(intro, 'Зачем нужно оглавление', 'why');
      add(intro, 'Как устроен поиск', 'search');
      const practice = add(doc.outline, 'Практика', 'practice', true);
      add(practice, 'Внимание и текст', 'attention');
      const results = add(doc.outline, 'Итоги', 'results', true);
      add(results, 'Что дальше', 'next');
      add(doc.outline, 'Приложение', 'appendix');
    }

    doc.end();
  });
}

const longParagraph = (topic) =>
  `${topic} — это не просто слово, а способ смотреть на текст. Когда мы читаем внимательно, детали складываются в картину, а картина — в смысл. Попробуйте замедлиться на одном абзаце и заметить, как меняется восприятие. ` +
  `Внимание к ритму предложения помогает увидеть авторский замысел. Внимание к паузам помогает услышать голос текста. Внимание к структуре помогает удержать целое. ` +
  `Поиск по документу экономит время, а оглавление показывает маршрут. Вместе они превращают чтение в спокойное исследование.`;

const pdfPages = [
  {
    cover: {
      title: 'Внимательное чтение',
      subtitle: 'Небольшое руководство по работе с текстом',
      note: 'Нажмите на значок содержания в верхней панели, чтобы открыть вложенные закладки этого PDF. Попробуйте найти слово «внимание» с помощью поиска в правом нижнем углу.',
    },
  },
  {
    blocks: [
      { heading: 1, text: 'Введение', key: 'intro' },
      { text: longParagraph('Внимательное чтение') },
      { heading: 2, text: 'Зачем нужно оглавление', key: 'why' },
      { text: 'Оглавление — это карта документа. В больших файлах без него легко потеряться. Закладки PDF хранят структуру глав и подразделов, поэтому мы используем именно их, а не догадки по размеру шрифта.' },
      { text: longParagraph('Навигация по разделам') },
      { heading: 2, text: 'Как устроен поиск', key: 'search' },
      { text: 'Поиск находит слова на всех страницах, даже если они разбиты на несколько текстовых фрагментов. В этом PDF слово «внимание» встречается не один раз: внимание к деталям, внимание к паузам, внимание к структуре.' },
    ],
  },
  {
    blocks: [
      { heading: 1, text: 'Практика', key: 'practice' },
      { text: 'Теория полезна, когда за ней следует практика. Откройте оглавление и перейдите к разделу «Внимание и текст». Затем вернитесь к введению и сравните, как работает переход по закладке с точной вертикальной позицией.' },
      { heading: 2, text: 'Внимание и текст', key: 'attention' },
      { text: longParagraph('Практика внимания') },
      { text: 'Попробуйте прочитать абзац дважды. Первый раз — быстро, чтобы понять общий смысл. Второй раз — медленно, чтобы заметить, где именно внимание цепляется за детали. Этот приём работает и с большими документами, и с короткими заметками.' },
      { text: longParagraph('Возвращение к главному') },
    ],
  },
  {
    blocks: [
      { heading: 1, text: 'Итоги', key: 'results' },
      { text: 'Внимательное чтение не требует специальных инструментов, но хорошая читалка убирает лишние препятствия. Оглавление, поиск и аккуратная прокрутка оставляют читателя наедине с текстом.' },
      { text: longParagraph('Спокойное чтение') },
      { heading: 2, text: 'Что дальше', key: 'next' },
      { text: 'Попробуйте найти фразу «поиск по документу» на этой странице. Затем закройте поиск клавишей Escape и проверьте, что подсветка исчезла.' },
      { heading: 1, text: 'Приложение', key: 'appendix' },
      { text: 'Все совпадения в этом PDF можно листать клавишами Enter и Shift+Enter. Текущее совпадение выделяется ярче остальных, а страница с ним отрисовывается автоматически, даже если до неё далеко.' },
      { text: longParagraph('Приложение и заметки') },
    ],
  },
];

const pdfWithOutline = await createPdf({
  title: 'Внимательное чтение',
  withOutline: true,
  pages: pdfPages,
});
writeFileSync(resolve(outDir, 'sample.pdf'), pdfWithOutline);

const pdfWithoutOutline = await createPdf({
  title: 'Документ без закладок',
  withOutline: false,
  pages: [
    {
      blocks: [
        { heading: 1, text: 'Без закладок', key: 'none' },
        { text: longParagraph('Этот PDF') },
        { text: 'У этого файла намеренно нет закладок. В оглавлении читалка покажет список страниц, а не выдуманные разделы. Поиск при этом продолжает работать: найдите слово «внимание».' },
      ],
    },
    {
      blocks: [
        { heading: 1, text: 'Вторая страница', key: 'second' },
        { text: longParagraph('Вторая страница') },
        { text: 'Здесь тоже есть слово внимание. Проверьте переход по страницам и подсветку совпадений.' },
      ],
    },
  ],
});
writeFileSync(resolve(outDir, 'no-outline.pdf'), pdfWithoutOutline);
writeFileSync(resolve(outDir, 'broken.pdf'), 'Это не PDF-файл, а текст с неправильным расширением.');
writeFileSync(resolve(outDir, 'plain.txt'), 'Простой текст без глав и заголовков.\n\nЗдесь есть только несколько абзацев для проверки читалки.\n');

console.log(`Fixtures written to ${outDir}${hasCyrillicFont ? '' : ' (Latin fallback font)'}`);
