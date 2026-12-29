// Office Script "Sync NPD dash": Excel > Automate > New Script, paste all of this, Save.
// Run by hand: sends the data itself. Run by Power Automate: scripts may not call the web there,
// so it only returns the data and the flow's HTTP action sends it.
const DASH_URL = 'https://TEN-DASH.vercel.app';
const EMAIL = 'ten@congty.com'; // shown in each card's history
const TEAM = 'PD&D';

const NAMES = ['NPD Plan 2027', 'NPD Plan 2026', 'Meeting Notes', 'Step-In-Progess'];
const LINK_HEADERS = ['ref link', 'ba report', 'document link'];

interface SheetData { name: string; values: (string | number | boolean)[][]; links: { [cell: string]: string }; }

async function main(workbook: ExcelScript.Workbook): Promise<string> {
  const sheets: SheetData[] = [];
  for (const name of NAMES) {
    const range = workbook.getWorksheet(name)?.getUsedRange(true);
    if (!range) continue;
    const values = range.getValues() as (string | number | boolean)[][];
    const links: { [cell: string]: string } = {};
    const head = values.findIndex(r => r.some(c => clean(c) === 'product name'));
    if (head >= 0 && name.startsWith('NPD Plan')) {
      const cols = values[head].map((c, i) => (LINK_HEADERS.includes(clean(c)) ? i : -1)).filter(i => i >= 0);
      for (let r = head + 1; r < values.length; r++) {
        for (const c of cols) {
          if (values[r][c] === '') continue;
          const url = range.getCell(r, c).getHyperlink()?.address;
          if (url) links[`${r}:${c}`] = url;
        }
      }
    }
    sheets.push({ name, values, links });
  }
  const body = JSON.stringify({ email: EMAIL, team: TEAM, sheets });
  try {
    const res = await fetch(`${DASH_URL}/api/npd?op=sync`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    console.log(await res.text());
  } catch (e) {
    console.log('Not sent from the script: normal in Power Automate, otherwise check DASH_URL.');
  }
  return body;
}

function clean(v: string | number | boolean): string {
  return String(v).replace(/\s+/g, ' ').trim().toLowerCase();
}
