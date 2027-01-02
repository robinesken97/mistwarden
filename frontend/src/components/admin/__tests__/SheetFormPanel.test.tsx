/**
 * Admin settings' Sheet form PDF: how many of the uploaded form's fields
 * Mistwarden fills, and the server's reason when it refuses an upload. The
 * form is a small one made here with pdf-lib.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PDFDocument } from 'pdf-lib';

const api = vi.hoisted(() => ({ getServerConfig: vi.fn(), getSheetForm: vi.fn(), uploadSheetForm: vi.fn(), deleteSheetForm: vi.fn() }));
vi.mock('@/services/api', () => ({ api, default: api }));

import SheetFormPanel from '../SheetFormPanel';

async function form(names: string[]): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 300]);
  names.forEach((name, i) => doc.getForm().createTextField(name).addToPage(page, { x: 10, y: 250 - i * 25, width: 200, height: 20 }));
  return (await doc.save()).buffer as ArrayBuffer;
}

const show = () => render(<QueryClientProvider client={new QueryClient()}><SheetFormPanel /></QueryClientProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  api.getServerConfig.mockResolvedValue({ sheetForm: { available: true } });
});

describe('Sheet form PDF', () => {
  it('says when no form is uploaded, without asking for one that is not there', async () => {
    api.getServerConfig.mockResolvedValue({ sheetForm: { available: false } });
    show();
    expect(await screen.findByText('No form uploaded')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload form' })).toBeInTheDocument();
    expect(api.getSheetForm).not.toHaveBeenCalled();
  });

  it('counts the uploaded form’s fields it fills', async () => {
    api.getSheetForm.mockResolvedValue(await form(['CharacterName', 'Race ', 'Something else']));
    show();
    expect(await screen.findByText('Mistwarden fills 2 of its 3 fields.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /remove/i })).toBeInTheDocument();
  });

  it('shows the server’s reason for refusing a file', async () => {
    api.getSheetForm.mockRejectedValue({ response: { status: 404 } });
    api.uploadSheetForm.mockRejectedValue({ isAxiosError: true, response: { status: 400, data: { message: 'The PDF has no form fields to fill.' } } });
    show();
    await screen.findByText('No form uploaded');
    fireEvent.change(screen.getByLabelText('Sheet form PDF file'), { target: { files: [new File(['%PDF-1.7'], 'plain.pdf', { type: 'application/pdf' })] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('The PDF has no form fields to fill.');
  });

  it('asks before it deletes the uploaded form', async () => {
    api.getSheetForm.mockResolvedValue(await form(['CharacterName']));
    api.deleteSheetForm.mockResolvedValue(undefined);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    expect(api.deleteSheetForm).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(api.deleteSheetForm).toHaveBeenCalledTimes(1));
  });
});
