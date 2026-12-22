// Plugin entry. Dated tasks in your notes go to one Google Calendar you pick, one way. Nothing else leaves your computer.
// Tokens and the list of made events are kept in this plugin's own data.json inside your vault, never anywhere else.
import { Notice, Plugin, PluginSettingTab, Setting, requestUrl, type App } from 'obsidian';
import { calendarEntries, parseTasks, type CalendarEntry } from './tasks.ts';
import { guarded, type HttpFn } from './http.ts';
import { authorizeUrl, exchangeCode, newPkce, type Tokens } from './pkce.ts';
import { startLoopback } from './loopback.ts';
import { pickClient } from './googleClient.ts';
import { CalendarClient, type CalendarInfo } from './calendar.ts';
import { applyLimit, verify as verifyLicence } from './licence.ts';
import { DEFAULT_OPTIONS, removeAll, runSync, type SyncOptions, type SyncState } from './sync.ts';

interface Settings { licenceKey: string; clientId: string; clientSecret: string; tokens: Tokens | null; calendarId: string; calendarName: string; state: SyncState; options: SyncOptions; autoMinutes: number }
const DEFAULTS: Settings = { licenceKey: '', clientId: '', clientSecret: '', tokens: null, calendarId: '', calendarName: '', state: {}, options: { ...DEFAULT_OPTIONS, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }, autoMinutes: 0 };

const http: HttpFn = guarded(async (r) => {
  const res = await requestUrl({ url: r.url, method: r.method, headers: r.headers, body: r.body, throw: false });
  let json: any = null; try { json = res.json; } catch { /* an empty answer */ }
  return { status: res.status, json };
});

export default class DueDatesToCalendar extends Plugin {
  settings: Settings = DEFAULTS;
  private busy = false;
  licensed = false;
  licenceEmail = '';
  private timer: number | null = null;

  async onload(): Promise<void> {
    const saved = (await this.loadData()) as Partial<Settings> | null;
    this.settings = { ...DEFAULTS, ...saved, options: { ...DEFAULTS.options, ...(saved?.options || {}) } };
    await this.checkLicence();
    this.addSettingTab(new SettingsTab(this.app, this));
    this.addCommand({ id: 'show-dated-tasks', name: 'Show my dated tasks', callback: () => { void this.showDatedTasks(); } });
    this.addCommand({ id: 'connect-google', name: 'Connect to Google Calendar', callback: () => { void this.connect(); } });
    this.addCommand({ id: 'sync-now', name: 'Send dated tasks to the calendar now', callback: () => { void this.syncNow(true); } });
    this.addCommand({ id: 'remove-synced', name: 'Remove all events this plugin made', callback: () => { void this.removeSynced(); } });
    this.schedule();
  }
  onunload(): void { if (this.timer !== null) window.clearInterval(this.timer); }

  async checkLicence(): Promise<void> {
    const r = await verifyLicence(this.settings.licenceKey);
    this.licensed = r.valid; this.licenceEmail = r.email || '';
  }

  schedule(): void {
    if (this.timer !== null) { window.clearInterval(this.timer); this.timer = null; }
    if (this.settings.autoMinutes > 0 && this.settings.tokens && this.settings.calendarId) {
      this.timer = window.setInterval(() => { void this.syncNow(false); }, this.settings.autoMinutes * 60_000);
      this.registerInterval(this.timer);
    }
  }
  async save(): Promise<void> { await this.saveData(this.settings); }

  async readEntries(): Promise<CalendarEntry[]> {
    const tasks = [];
    for (const file of this.app.vault.getMarkdownFiles()) tasks.push(...parseTasks(await this.app.vault.cachedRead(file), file.path));
    return calendarEntries(tasks, { includeDone: true });
  }
  async showDatedTasks(): Promise<void> {
    const entries = (await this.readEntries()).filter((e) => !e.done);
    if (!entries.length) { new Notice('No open tasks with a due or scheduled date were found.'); return; }
    const next = entries.slice(0, 5).map((e) => `${e.date}${e.time ? ' ' + e.time : ''}  ${e.title}`).join('\n');
    new Notice(`${entries.length} dated tasks. Next:\n${next}`, 10000);
  }

  client(): CalendarClient | null {
    const s = this.settings, cfg = pickClient(s.clientId, s.clientSecret); if (!s.tokens || !cfg) return null;
    return new CalendarClient(http, cfg, s.tokens, (t) => { s.tokens = t; void this.save(); });
  }
  async connect(): Promise<void> {
    const cfg = pickClient(this.settings.clientId, this.settings.clientSecret);
    if (!cfg) { new Notice('This copy of the plugin has no Google client. Enter your own client ID in the settings.'); return; }
    try {
      const pkce = await newPkce(), lb = await startLoopback(pkce.state);
      window.open(authorizeUrl(cfg.clientId, lb.redirectUri, pkce));
      new Notice('Finish the sign-in in your browser.');
      const { code } = await lb.result;
      this.settings.tokens = await exchangeCode(http, cfg, code, pkce.verifier, lb.redirectUri);
      await this.save(); new Notice('Connected to Google. Now pick a calendar in the settings.');
    } catch (e) { new Notice((e as Error).message); }
  }
  async calendars(): Promise<CalendarInfo[]> { const c = this.client(); return c ? c.listCalendars() : []; }

  async syncNow(loud: boolean): Promise<void> {
    if (this.busy) return;
    const c = this.client();
    if (!c || !this.settings.calendarId) { if (loud) new Notice('Connect to Google and pick a calendar in the settings first.'); return; }
    this.busy = true;
    try {
      const limited = applyLimit(await this.readEntries(), this.licensed, this.settings.options.doneTasks);
      const r = await runSync(c, this.settings.calendarId, limited.entries, this.settings.state, this.settings.options);
      this.settings.state = r.state; await this.save();
      const msg = `Calendar: ${r.created} added, ${r.updated + r.recreated} changed, ${r.removed} removed.` + (limited.held ? `\nFree mode sends 20 tasks. ${limited.held} later tasks were held back. A licence key removes the limit.` : '') + (r.stopped ? '\n' + r.stopped : '') + (r.errors.length ? '\n' + r.errors[0] : '');
      if (loud || r.errors.length || r.stopped || limited.held) new Notice(msg, 8000);
    } catch (e) { new Notice((e as Error).message, 8000); } finally { this.busy = false; }
  }
  async removeSynced(): Promise<void> {
    const c = this.client(); if (!c || !this.settings.calendarId) return;
    const r = await removeAll(c, this.settings.calendarId, this.settings.state);
    this.settings.state = r.state; await this.save();
    new Notice(`Removed ${r.removed} events.` + (r.errors.length ? '\n' + r.errors[0] : ''));
  }
}

class SettingsTab extends PluginSettingTab {
  constructor(app: App, private plugin: DueDatesToCalendar) { super(app, plugin); }
  display(): void {
    const { containerEl: el } = this, p = this.plugin, s = p.settings; el.empty();
    el.createEl('p', { text: 'Sends your dated tasks to one Google Calendar, one way. Google may show a warning screen at sign-in, and until Google finishes its review at most 100 people can connect. Task text goes only to the calendar you pick.' });
    new Setting(el).setName('Licence key').setDesc(s.licenceKey ? (p.licensed ? 'Valid. Licensed to ' + p.licenceEmail + '. All dated tasks are sent.' : 'Not valid. Free mode: the soonest 20 tasks are sent.') : 'Free mode: the soonest 20 tasks are sent. Paste your key to send all of them. The key is checked on this computer; nothing is sent anywhere.').addText((t) => t.setPlaceholder('DDC1....').setValue(s.licenceKey).onChange(async (v) => { s.licenceKey = v.trim(); await p.save(); await p.checkLicence(); }));
    new Setting(el).setName('Your own Google client ID').setDesc('Optional. Leave empty to use the plugin\'s own sign-in. Fill it only to use a Desktop app client from your own Google Cloud project; set that project\'s publishing status to In production, because Google ends sign-ins made in Testing status after 7 days.').addText((t) => t.setValue(s.clientId).onChange(async (v) => { s.clientId = v.trim(); await p.save(); }));
    new Setting(el).setName('Your own Google client secret').setDesc('Only with your own client ID, and only if Google gave you one.').addText((t) => t.setValue(s.clientSecret).onChange(async (v) => { s.clientSecret = v.trim(); await p.save(); }));
    new Setting(el).setName(s.tokens ? 'Connected' : 'Not connected').addButton((b) => b.setButtonText(s.tokens ? 'Connect again' : 'Connect').onClick(() => { void p.connect(); }));
    if (s.tokens) new Setting(el).setName('Calendar').setDesc(s.calendarName ? 'Using: ' + s.calendarName : 'Pick where tasks go.').addButton((b) => b.setButtonText('Choose').onClick(async () => {
      try {
        const list = (await p.calendars()).filter((c) => c.writable);
        const dd = new Setting(el).setName('Pick a calendar').addDropdown((d) => { for (const c of list) d.addOption(c.id, c.name); d.setValue(s.calendarId); d.onChange(async (v) => { s.calendarId = v; s.calendarName = list.find((c) => c.id === v)?.name || ''; s.state = {}; await p.save(); p.schedule(); this.display(); }); });
        void dd;
      } catch (e) { new Notice((e as Error).message); }
    }));
    new Setting(el).setName('Time zone').setDesc('For tasks with a time.').addText((t) => t.setValue(s.options.timeZone).onChange(async (v) => { s.options.timeZone = v.trim() || 'UTC'; await p.save(); }));
    new Setting(el).setName('Minutes per timed task').addText((t) => t.setValue(String(s.options.durationMinutes)).onChange(async (v) => { s.options.durationMinutes = Math.max(5, Number(v) || 30); await p.save(); }));
    new Setting(el).setName('Done tasks').setDesc('Remove them from the calendar, or keep them with a tick.').addDropdown((d) => d.addOption('remove', 'Remove').addOption('mark', 'Keep with a tick').setValue(s.options.doneTasks).onChange(async (v) => { s.options.doneTasks = v as 'remove' | 'mark'; await p.save(); }));
    new Setting(el).setName('Send automatically every (minutes)').setDesc('0 means only when you run the command.').addText((t) => t.setValue(String(s.autoMinutes)).onChange(async (v) => { s.autoMinutes = Math.max(0, Number(v) || 0); await p.save(); p.schedule(); }));
  }
}
