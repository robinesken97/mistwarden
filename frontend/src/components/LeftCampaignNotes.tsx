/**
 * Notes and saved rolls from campaigns the player is no longer in.
 *
 * Removing a player from a campaign keeps their personal notes and saved
 * rolls for it, but the campaign page, where the notes panel is, is closed to
 * them. This dashboard section lets them read and download what they wrote.
 * It shows only when there is something to show. Deleting the campaign
 * deletes these too, so the section says so.
 *
 * The dialog fetches the text of the note being read, as the campaign's notes
 * panel does. Download asks for every note of the campaign in one request.
 */
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, NotebookPen } from 'lucide-react';
import Markdown from '@/components/common/Markdown';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { api } from '@/services/api';
import { leftCampaignNoteQuery, useLeftCampaignsQuery } from '@/hooks/queries';
import { apiErrorMessage } from '@/utils/errors';
import { downloadTextFile } from '@/utils/download';
import { leftCampaignFilename, leftCampaignMarkdown } from '@/utils/leftCampaignNotes';
import { savedRollDetail } from '@/utils/savedRolls';
import type { LeftCampaignDetail, LeftCampaignSummary, PersonalNoteSummary } from '@/types';
import '@/styles/note-markdown.css';
import { Row, RowGroup } from '@/components/ui/Row';
import { facts, since } from '@/components/common/rowParts';
import { cn } from '@/utils/cn';
import OpenRow, { ROW_CHEVRON } from '@/components/common/OpenRow';
import { RingSymbol } from '@/components/common/ChangeList';

const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** The note being read, fetched when it is opened. */
function NoteText({ campaignId, note }: { campaignId: string; note: PersonalNoteSummary }) {
  const { data, error } = useQuery(leftCampaignNoteQuery(campaignId, note));
  return error ? (
    <p role="alert" className="text-sm text-danger-ink">{apiErrorMessage(error) ?? 'Failed to load this note.'}</p>
  ) : !data ? (
    <p className="text-sm text-ink-muted">Loading the note.</p>
  ) : data.content ? (
    <div className="prose-notes text-ink-secondary!">
      <Markdown>{data.content}</Markdown>
    </div>
  ) : (
    <p className="text-sm text-ink-muted">This note is empty.</p>
  );
}

function LeftCampaignDialog({ campaign, onClose }: { campaign: LeftCampaignSummary | null; onClose: () => void }) {
  const [detail, setDetail] = useState<LeftCampaignDetail | null>(null);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  // Bumped whenever the dialog opens or closes, so a download still fetching
  // for a dialog that has gone stops and saves nothing.
  const opening = useRef(0);

  useEffect(() => {
    opening.current += 1;
    setDownloading(false);
    setDownloadError('');
    if (!campaign) return;
    let cancelled = false;
    setDetail(null);
    setError('');
    setSelectedId(null);
    api
      .getLeftCampaign(campaign.id)
      .then((loaded) => {
        if (cancelled) return;
        setDetail(loaded);
        setSelectedId(loaded.notes[0]?.id ?? null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(apiErrorMessage(err) ?? 'Failed to load your notes.');
      });
    return () => {
      cancelled = true;
    };
  }, [campaign]);

  /** Fetch every note's text in one request, then save the file. */
  const downloadAll = async () => {
    if (!detail || downloading) return;
    const started = opening.current;
    setDownloadError('');
    setDownloading(true);
    try {
      // A campaign with no notes has nothing to ask for; its saved rolls are in the detail.
      const notes = detail.notes.length > 0 ? (await api.getLeftCampaignNotes(detail.campaign.id)).notes : [];
      if (opening.current !== started) return;
      downloadTextFile(
        leftCampaignFilename(detail.campaign.name),
        leftCampaignMarkdown({ campaign: detail.campaign, notes, macros: detail.macros }),
        'text/markdown'
      );
    } catch (err: unknown) {
      if (opening.current !== started) return;
      setDownloadError(apiErrorMessage(err) ?? 'Failed to fetch your notes.');
    } finally {
      if (opening.current === started) setDownloading(false);
    }
  };

  return (
    <Modal
      open={campaign !== null}
      onClose={onClose}
      title={`Your notes from ${campaign?.name ?? ''}`}
      icon={NotebookPen}
      footer={
        <>
          <Button variant="soft" onClick={onClose}>
            Close
          </Button>
          <Button variant="soft-accent" onClick={() => void downloadAll()} disabled={!detail} loading={downloading}>
            Download
          </Button>
        </>
      }
    >
      {(error || downloadError) && <p role="alert" className="pb-4 text-sm text-danger-ink">{error || downloadError}</p>}
      {downloading && <p role="status" className="pb-4 text-sm text-ink-muted">Fetching your notes for the download.</p>}
      {!detail && !error && <p className="text-sm text-ink-muted">Loading your notes.</p>}
      {detail && (
        <>
          {detail.notes.length > 0 ? (
            <RowGroup title="Notes" count={detail.notes.length}>
              <ul aria-label="Your notes">
                {detail.notes.map((note) => {
                  const open = note.id === selectedId;
                  return (
                    // The opened note stands in its place on the lighter surface with the lilac edge (rules §5).
                    <li key={note.id} data-row-item className={cn(open && '-mx-2.5 rounded-xl bg-fill px-2.5 ring-1 ring-inset ring-brand/50 [&>:first-child]:border-t-0! [&+li>*]:border-t-0!')}>
                      <Row
                        as="button"
                        aria-label={note.title}
                        aria-pressed={open}
                        onClick={() => setSelectedId(note.id)}
                        className="w-full text-left"
                        lead={<RingSymbol grey><FileText /></RingSymbol>}
                        title={<span className="wrap-anywhere">{note.title}</span>}
                        line={note.updatedAt ? `${since('Updated', note.updatedAt)}.` : undefined}
                      />
                      {open && <article className="min-w-0 pb-3 pl-13"><NoteText campaignId={detail.campaign.id} note={note} /></article>}
                    </li>
                  );
                })}
              </ul>
            </RowGroup>
          ) : (
            <p className="text-sm text-ink-muted">You kept no notes in this campaign.</p>
          )}

          {detail.macros.length > 0 && (
            <RowGroup title="Saved rolls" count={detail.macros.length}>
              <ul>
                {detail.macros.map((macro) => (
                  <li key={macro.id} data-row="">
                    <Row
                      title={<span className="wrap-anywhere">{macro.name}</span>}
                      line={facts(<span className="font-semibold text-ink wrap-anywhere">{macro.expression}</span>, savedRollDetail(macro))}
                    />
                  </li>
                ))}
              </ul>
            </RowGroup>
          )}
        </>
      )}
    </Modal>
  );
}

export default function LeftCampaignNotes() {
  const { data: campaigns = [] } = useLeftCampaignsQuery();
  const [opened, setOpened] = useState<LeftCampaignSummary | null>(null);

  if (campaigns.length === 0) return null;

  return (
    <>
      <RowGroup
        title="Campaigns you have left"
        icon={NotebookPen}
        headAs="h2"
        note="You are no longer in these campaigns, but your personal notes and saved rolls from them are still yours to read and download. If a campaign is deleted, they are deleted with it, so download anything you want to keep."
      >
        {campaigns.map((campaign) => (
          <OpenRow
            key={campaign.id}
            lead={<RingSymbol grey><NotebookPen /></RingSymbol>}
            title={campaign.name}
            line={`${count(campaign.notes.length, 'note', 'notes')}, ${count(campaign.macros.length, 'saved roll', 'saved rolls')}.`}
            label={`Open your notes from ${campaign.name}`}
            onOpen={() => setOpened(campaign)}
            trailing={ROW_CHEVRON}
          />
        ))}
      </RowGroup>
      <LeftCampaignDialog campaign={opened} onClose={() => setOpened(null)} />
    </>
  );
}
