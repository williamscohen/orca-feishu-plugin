/** @jsxImportSource preact */
import type { JSX } from 'preact'
import {
  ASYNC_REPLY_TITLE_MODES,
  GROUP_RECENT_CONTEXT_MAX,
  MAX_ASYNC_REPLY_TITLE_LENGTH,
  MAX_ASYNC_WAIT_NOTICE_LENGTH,
  REPLY_TIMEOUT_MINUTES,
  type AsyncReplyTitleMode
} from '../config'
import { normalizeReplyCardMode, REPLY_CARD_MODES } from '../reply-card'
import type { BotView } from '../protocol'
import { Alert, Chevron, Switch } from './components'
import type { ConsoleProps } from './console-props'
import { countAllowlistIds } from './format'
import { Icon, ModeWireframe } from './icons'

const MODE_KEYS: Record<string, { title: string; desc: string; tag?: string }> = {
  smart: { title: 'modeSmart', desc: 'modeSmartDesc', tag: 'modeSmartTag' },
  compact: { title: 'modeCompact', desc: 'modeCompactDesc' },
  expanded: { title: 'modeExpanded', desc: 'modeExpandedDesc' },
  classic: { title: 'modeClassic', desc: 'modeClassicDesc' }
}

const TITLE_MODE_KEYS: Record<AsyncReplyTitleMode, string> = {
  default: 'asyncReplyTitleModeDefault',
  custom: 'asyncReplyTitleModeCustom',
  hidden: 'asyncReplyTitleModeHidden'
}

function botOptions(
  bots: BotView[],
  current: string,
  tr: ConsoleProps['tr']
): { value: string; label: string }[] {
  const options = bots.map((bot) => ({
    value: bot.name,
    label: bot.paused ? tr('botPaused', { name: bot.name }) : bot.name
  }))
  if (current && !options.some((option) => option.value === current)) {
    options.unshift({ value: current, label: tr('botCurrent', { name: current }) })
  }
  return options
}

export function RoutingTab(props: ConsoleProps): JSX.Element {
  const { tr, draft, bots, botsError, botsLoading, busy } = props
  const options = botOptions(bots, draft.botName, tr)
  const botList = bots.length > 0 ? bots : draft.botName ? [{ id: 'current', name: draft.botName, agent: '', paused: false }] : []
  const groupCount = countAllowlistIds(draft.groupAllowlist)
  const groupMemberCount = countAllowlistIds(draft.groupSenderAllowlist)
  const isClassicCard = draft.replyCardMode === 'classic'

  return (
    <>
      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('primaryBotTitle')}</h3>
            <p class="fb-card-desc">{tr('primaryBotDesc')}</p>
          </div>
          <button
            type="button"
            class="btn btn-sm"
            disabled={busy || botsLoading}
            onClick={props.onRefreshBots}
          >
            <Icon name="refresh" size={13} />
            {botsLoading ? tr('refreshing') : tr('refreshBots')}
          </button>
        </div>
        <div class="field">
          <label class="field-label" for="routing-primary-bot">
            {tr('primaryBotLabel')}
          </label>
          <div class="select-wrap">
            <select
              id="routing-primary-bot"
              class="select"
              value={draft.botName}
              disabled={busy}
              onChange={(event) => props.onAutoSave({ botName: event.currentTarget.value })}
            >
              {draft.botName === '' ? (
                <option value="" disabled>
                  {tr('botSelectPlaceholder')}
                </option>
              ) : null}
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <Chevron />
          </div>
          <p class="field-hint">
            {botsError ? tr('botsLoadFailedPrefix', { error: botsError }) : tr('botHint')}
          </p>
        </div>
        {botsError ? <Alert tone="warning">{botsError}</Alert> : null}

        <div>
          <div class="fb-card-head">
            <span class="setting-label">{tr('routableLabel')}</span>
            <span class="badge badge-primary">
              {tr('routableCount', { count: draft.routableBots.length })}
            </span>
          </div>
          {botList.length === 0 ? (
            <p class="field-hint">{tr('botsEmptyHint')}</p>
          ) : (
            <div class="chip-matrix">
              {botList.map((bot) => {
                const checked = draft.routableBots.some(
                  (name) => name.toLowerCase() === bot.name.toLowerCase()
                )
                return (
                  <button
                    key={bot.id || bot.name}
                    type="button"
                    class={`route-chip${checked ? ' is-checked' : ''}`}
                    aria-pressed={checked ? 'true' : 'false'}
                    disabled={busy}
                    onClick={() => {
                      const next = checked
                        ? draft.routableBots.filter(
                            (name) => name.toLowerCase() !== bot.name.toLowerCase()
                          )
                        : [...draft.routableBots, bot.name]
                      const unique = next.filter(
                        (name, index) =>
                          next.findIndex(
                            (other) => other.toLowerCase() === name.toLowerCase()
                          ) === index
                      )
                      props.onAutoSave({ routableBots: unique })
                    }}
                  >
                    <span>{checked ? '✓' : '+'}</span>
                    <span>/{bot.name}</span>
                    {bot.paused ? (
                      <span class="badge badge-amber">{tr('appStopped')}</span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          )}
          <p class="field-hint">{tr('routableHint')}</p>
        </div>
      </section>

      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('cardModeTitle')}</h3>
            <p class="fb-card-desc">{tr('cardModeDesc')}</p>
          </div>
        </div>
        <div class="mode-grid" role="group" aria-label={tr('cardModeTitle')}>
          {REPLY_CARD_MODES.map((mode) => {
            const meta = MODE_KEYS[mode] ?? MODE_KEYS.smart
            const selected = draft.replyCardMode === mode
            return (
              <button
                key={mode}
                type="button"
                class={`mode-card${selected ? ' is-selected' : ''}`}
                aria-pressed={selected ? 'true' : 'false'}
                disabled={busy}
                onClick={() =>
                  props.onAutoSave({ replyCardMode: normalizeReplyCardMode(mode) })
                }
              >
                <span class="mode-wireframe">
                  <ModeWireframe mode={mode} />
                </span>
                <span class="mode-title-row">
                  <span>{tr(meta.title)}</span>
                  {meta.tag ? <span class="badge badge-primary">{tr(meta.tag)}</span> : null}
                </span>
                <span class="mode-desc">{tr(meta.desc)}</span>
              </button>
            )
          })}
        </div>
        <div class="setting-group">
          <Switch
            checked={draft.streamingReplyEnabled}
            onChange={(checked) => props.onAutoSave({ streamingReplyEnabled: checked })}
            disabled={busy || isClassicCard}
            label={tr('capStreamingReply')}
            hint={tr('capStreamingReplyHint')}
          />
          <Switch
            checked={draft.replyCardMetaFooter}
            onChange={(checked) => props.onAutoSave({ replyCardMetaFooter: checked })}
            disabled={busy || isClassicCard}
            label={tr('capReplyMetaFooter')}
            hint={tr('capReplyMetaFooterHint')}
          />
        </div>
        {isClassicCard ? <p class="field-hint">{tr('cardEnhancementsClassicHint')}</p> : null}
      </section>

      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('capabilitiesTitle')}</h3>
            <p class="fb-card-desc">{tr('capabilitiesDesc')}</p>
          </div>
        </div>
        <div class="setting-group">
          <Switch
            checked={draft.onItReaction}
            onChange={(checked) => props.onAutoSave({ onItReaction: checked })}
            label={tr('capOnIt')}
            hint={tr('capOnItHint')}
          />
          <Switch
            checked={draft.showProgress}
            onChange={(checked) => props.onAutoSave({ showProgress: checked })}
            label={tr('capProgress')}
            hint={tr('capProgressHint')}
          />
          <Switch
            checked={draft.imageTransferEnabled}
            onChange={(checked) => props.onAutoSave({ imageTransferEnabled: checked })}
            label={tr('capImages')}
            hint={tr('capImagesHint')}
          />
          <Switch
            checked={draft.fileTransferEnabled}
            onChange={(checked) => props.onAutoSave({ fileTransferEnabled: checked })}
            label={tr('capFiles')}
            hint={tr('capFilesHint')}
          />
          <Switch
            checked={draft.asyncPushEnabled}
            onChange={(checked) => props.onAutoSave({ asyncPushEnabled: checked })}
            label={tr('capAsync')}
            hint={tr('capAsyncHint')}
          />

          <div class="async-copy-settings">
            <div class="field">
              <label class="field-label" for="routing-async-wait-dm">
                {tr('asyncWaitNoticeDmLabel')}
              </label>
              <textarea
                id="routing-async-wait-dm"
                class="textarea"
                rows={2}
                maxLength={MAX_ASYNC_WAIT_NOTICE_LENGTH}
                value={draft.asyncWaitNoticeDm}
                placeholder={tr('asyncWaitNoticeDmPlaceholder')}
                disabled={!draft.asyncPushEnabled}
                aria-label={tr('asyncWaitNoticeDmLabel')}
                onInput={(event) =>
                  props.onDraftChange({ asyncWaitNoticeDm: event.currentTarget.value })
                }
              />
            </div>
            <div class="field">
              <label class="field-label" for="routing-async-wait-group">
                {tr('asyncWaitNoticeGroupLabel')}
              </label>
              <textarea
                id="routing-async-wait-group"
                class="textarea"
                rows={2}
                maxLength={MAX_ASYNC_WAIT_NOTICE_LENGTH}
                value={draft.asyncWaitNoticeGroup}
                placeholder={tr('asyncWaitNoticeGroupPlaceholder')}
                disabled={!draft.asyncPushEnabled}
                aria-label={tr('asyncWaitNoticeGroupLabel')}
                onInput={(event) =>
                  props.onDraftChange({ asyncWaitNoticeGroup: event.currentTarget.value })
                }
              />
            </div>
            <p class="field-hint">{tr('asyncWaitNoticeHint')}</p>

            <div>
              <div class="field-label">{tr('asyncReplyTitleLabel')}</div>
              <div
                class="async-title-modes"
                role="group"
                aria-label={tr('asyncReplyTitleLabel')}
              >
                {ASYNC_REPLY_TITLE_MODES.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    class={`choice-card async-title-mode${draft.asyncReplyTitleMode === mode ? ' is-selected' : ''}`}
                    aria-pressed={draft.asyncReplyTitleMode === mode ? 'true' : 'false'}
                    disabled={!draft.asyncPushEnabled || busy}
                    onClick={() => props.onAutoSave({ asyncReplyTitleMode: mode })}
                  >
                    <strong class="choice-title">{tr(TITLE_MODE_KEYS[mode])}</strong>
                  </button>
                ))}
              </div>
              <p class="field-hint">{tr('asyncReplyTitleHint')}</p>
              {draft.asyncReplyTitleMode === 'custom' ? (
                <div class="field">
                  <label class="field-label" for="routing-async-title-custom">
                    {tr('asyncReplyTitleCustomLabel')}
                  </label>
                  <input
                    id="routing-async-title-custom"
                    class="input"
                    type="text"
                    maxLength={MAX_ASYNC_REPLY_TITLE_LENGTH}
                    value={draft.asyncReplyTitleCustom}
                    placeholder={tr('asyncReplyTitleCustomPlaceholder')}
                    disabled={!draft.asyncPushEnabled}
                    aria-label={tr('asyncReplyTitleCustomLabel')}
                    onInput={(event) =>
                      props.onDraftChange({ asyncReplyTitleCustom: event.currentTarget.value })
                    }
                  />
                  <p class="field-hint">{tr('asyncReplyTitleCustomHint')}</p>
                </div>
              ) : null}
              {draft.asyncReplyTitleMode === 'hidden' ? (
                <p class="field-hint">{tr('asyncReplyTitleHiddenHint')}</p>
              ) : null}
            </div>

            {!draft.asyncPushEnabled ? (
              <p class="field-hint">{tr('asyncCopyDisabledHint')}</p>
            ) : null}
          </div>
          <Switch
            checked={draft.itemCardsEnabled}
            onChange={(checked) => props.onAutoSave({ itemCardsEnabled: checked })}
            label={tr('capItemCards')}
            hint={tr('capItemCardsHint')}
          />
          <Switch
            checked={draft.docReadingEnabled}
            onChange={(checked) => props.onAutoSave({ docReadingEnabled: checked })}
            label={tr('capDocReading')}
            hint={tr('capDocReadingHint')}
          />
        </div>

        <div>
          <div class="fb-card-head range-head">
            <span class="setting-label">{tr('replyTimeoutLabel')}</span>
            <span class="badge badge-primary">
              {tr('minutes', { n: draft.replyTimeoutMinutes })}
            </span>
          </div>
          <div class="range-row">
            <span class="setting-hint">{REPLY_TIMEOUT_MINUTES.min}</span>
            <input
              class="range fb-range"
              type="range"
              min={REPLY_TIMEOUT_MINUTES.min}
              max={REPLY_TIMEOUT_MINUTES.max}
              step={1}
              value={draft.replyTimeoutMinutes}
              aria-label={tr('replyTimeoutLabel')}
              onInput={(event) =>
                props.onDraftChange({ replyTimeoutMinutes: Number(event.currentTarget.value) })
              }
              onChange={(event) =>
                props.onAutoSave({ replyTimeoutMinutes: Number(event.currentTarget.value) })
              }
            />
            <span class="setting-hint">{REPLY_TIMEOUT_MINUTES.max}</span>
          </div>
          <p class="field-hint">
            {tr('replyTimeoutHint', { default: REPLY_TIMEOUT_MINUTES.default })}
          </p>
        </div>
      </section>

      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('groupTitle')}</h3>
            <p class="fb-card-desc">{tr('groupNote')}</p>
          </div>
        </div>
        <div class="setting-group">
          <Switch
            checked={draft.groupsEnabled}
            onChange={(checked) => props.onAutoSave({ groupsEnabled: checked })}
            label={tr('groupsEnabled')}
            hint={tr('groupsEnabledHint')}
          />
        </div>

        <div class="hint-bar">
          <span class="hint-bar-text">
            {tr('groupWhitelistSummary', {
              groups: groupCount,
              members: groupMemberCount
            })}
          </span>
          <button
            type="button"
            class="btn btn-sm"
            onClick={() => props.onTab('access')}
          >
            {tr('goEditWhitelists')}
          </button>
        </div>

        <div>
          <div class="setting-label field-label">{tr('groupReplyModeLabel')}</div>
          <div class="choice-2col" role="group" aria-label={tr('groupReplyModeLabel')}>
            <button
              type="button"
              class={`choice-card${draft.groupReplyMode === 'in-place' ? ' is-selected' : ''}`}
              aria-pressed={draft.groupReplyMode === 'in-place' ? 'true' : 'false'}
              disabled={!draft.groupsEnabled || busy}
              onClick={() => props.onAutoSave({ groupReplyMode: 'in-place' })}
            >
              <strong class="choice-title">{tr('replyInPlace')}</strong>
              <span class="setting-hint">{tr('replyInPlaceDesc')}</span>
            </button>
            <button
              type="button"
              class={`choice-card${draft.groupReplyMode === 'owner-dm' ? ' is-selected' : ''}`}
              aria-pressed={draft.groupReplyMode === 'owner-dm' ? 'true' : 'false'}
              disabled={!draft.groupsEnabled || busy}
              onClick={() => props.onAutoSave({ groupReplyMode: 'owner-dm' })}
            >
              <strong class="choice-title">{tr('replyOwnerDm')}</strong>
              <span class="setting-hint">{tr('replyOwnerDmDesc')}</span>
            </button>
          </div>
          <p class="field-hint">{tr('groupReplyHint')}</p>
        </div>

        <div class="setting-group">
          <Switch
            checked={draft.groupThreadMode}
            onChange={(checked) => props.onAutoSave({ groupThreadMode: checked })}
            disabled={!draft.groupsEnabled || busy}
            label={tr('groupThreadLabel')}
            hint={tr('groupThreadHint')}
          />
        </div>

        <div>
          <div class="fb-card-head range-head">
            <span class="setting-label">{tr('groupContextLabel')}</span>
            <span class={`badge${draft.groupRecentContextMessages > 0 ? ' badge-amber' : ''}`}>
              {draft.groupRecentContextMessages === 0
                ? tr('groupContextOff')
                : tr('groupContextCount', { n: draft.groupRecentContextMessages })}
            </span>
          </div>
          <div class="range-row">
            <span class="setting-hint">0</span>
            <input
              class="range fb-range"
              type="range"
              min={0}
              max={GROUP_RECENT_CONTEXT_MAX}
              step={1}
              value={draft.groupRecentContextMessages}
              aria-label={tr('groupContextLabel')}
              onInput={(event) =>
                props.onDraftChange({
                  groupRecentContextMessages: Number(event.currentTarget.value)
                })
              }
              onChange={(event) =>
                props.onAutoSave({
                  groupRecentContextMessages: Number(event.currentTarget.value)
                })
              }
            />
            <span class="setting-hint">{GROUP_RECENT_CONTEXT_MAX}</span>
          </div>
          <p class="field-hint">{tr('groupContextHint')}</p>
        </div>

        <div>
          <div class="setting-label field-label">{tr('groupContextModeLabel')}</div>
          <div class="choice-2col" role="group" aria-label={tr('groupContextModeLabel')}>
            <button
              type="button"
              class={`choice-card${draft.groupContextMode === 'incremental' ? ' is-selected' : ''}`}
              aria-pressed={draft.groupContextMode === 'incremental' ? 'true' : 'false'}
              disabled={!draft.groupsEnabled || draft.groupRecentContextMessages === 0 || busy}
              onClick={() => props.onAutoSave({ groupContextMode: 'incremental' })}
            >
              <strong class="choice-title">{tr('groupContextIncremental')}</strong>
              <span class="setting-hint">{tr('groupContextIncrementalDesc')}</span>
            </button>
            <button
              type="button"
              class={`choice-card${draft.groupContextMode === 'window' ? ' is-selected' : ''}`}
              aria-pressed={draft.groupContextMode === 'window' ? 'true' : 'false'}
              disabled={!draft.groupsEnabled || draft.groupRecentContextMessages === 0 || busy}
              onClick={() => props.onAutoSave({ groupContextMode: 'window' })}
            >
              <strong class="choice-title">{tr('groupContextWindow')}</strong>
              <span class="setting-hint">{tr('groupContextWindowDesc')}</span>
            </button>
          </div>
          <p class="field-hint">{tr('groupContextModeHint')}</p>
        </div>

        <details class="fb-details nested-details">
          <summary class="fb-details-summary">
            <span class="fb-details-left">
              <span class="chevron" aria-hidden="true" />
              <span>{tr('groupOverridesLabel')}</span>
            </span>
            <span class="badge">
              {draft.groupRecentContextOverrides.trim() ? tr('groupContextCount', { n: draft.groupRecentContextOverrides.split(/\r?\n/).filter((line) => line.trim()).length }) : tr('groupContextOff')}
            </span>
          </summary>
          <div class="fb-details-body">
            <textarea
              class="textarea"
              rows={3}
              value={draft.groupRecentContextOverrides}
              placeholder={'oc_xxxxxxxxxxxxxxxx=10\noc_yyyyyyyyyyyyyyyy=0'}
              aria-label={tr('groupOverridesLabel')}
              disabled={!draft.groupsEnabled}
              onInput={(event) =>
                props.onDraftChange({ groupRecentContextOverrides: event.currentTarget.value })
              }
            />
            <p class="field-hint">{tr('groupOverridesHint')}</p>
          </div>
        </details>

        <Alert tone="info">{tr('groupPrivacyNote')}</Alert>
      </section>

      <p class="footnote">{tr('routingFootnote')}</p>
    </>
  )
}
