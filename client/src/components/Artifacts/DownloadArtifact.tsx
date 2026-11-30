import React, { useId, useState } from 'react';
import * as Ariakit from '@ariakit/react';
import { DropdownPopup, Spinner, useToastContext } from '@librechat/client';
import {
  Download,
  CircleCheckBig,
  FileCode,
  FileImage,
  FileText,
  Presentation,
} from 'lucide-react';
import type { SandpackPreviewRef } from '@codesandbox/sandpack-react/unstyled';
import type { ArtifactExportFormat } from '~/utils/artifactExport';
import type { Artifact, MenuItemProps } from '~/common';
import {
  useAttachmentLink,
  isLocallyStoredSource,
} from '~/components/Chat/Messages/Content/Parts/LogLink';
import useArtifactProps from '~/hooks/Artifacts/useArtifactProps';
import { exportArtifact, exportFilename, waitForExporter } from '~/utils/artifactExport';
import { isPreviewOnlyArtifact } from '~/utils/artifacts';
import { triggerDownload } from '~/utils/downloadFile';
import { useCodeState } from '~/Providers/EditorContext';
import { useLocalize } from '~/hooks';

type DownloadArtifactProps = {
  artifact: Artifact;
  previewRef?: React.MutableRefObject<SandpackPreviewRef | undefined>;
  /** Switches the panel to the preview tab so the sandbox iframe is mounted. */
  onShowPreview?: () => void;
  canExportVisual?: boolean;
};

const DownloadArtifact = ({
  artifact,
  previewRef,
  onShowPreview,
  canExportVisual = false,
}: DownloadArtifactProps) => {
  const localize = useLocalize();
  const menuId = useId();
  const { showToast } = useToastContext();
  const { currentCode } = useCodeState();
  const [isOpen, setIsOpen] = useState(false);
  const [isDownloaded, setIsDownloaded] = useState(false);
  const [exporting, setExporting] = useState<ArtifactExportFormat | null>(null);
  const { fileKey: fileName } = useArtifactProps({ artifact });

  /* Office artifacts (pptx/xlsx/docx) render a server-generated HTML
   * preview in `content`, not the binary file — serializing that blob
   * would download the preview instead of the original. Fetch the real
   * file through the same path the inline card uses. Source-code and
   * text artifacts keep the blob path: their `content` IS the file (and
   * reflects any in-panel edits). */
  const { download } = artifact;
  /* Only take the original-file branch when `useAttachmentLink` can
   * actually fetch something: a usable `filepath` (http target, share
   * route, or code-output URL) OR enough metadata for the local-file
   * API path (`isLocallyStoredSource` + file_id + user). A shared link
   * to a non-snapshotted code-execution artifact strips source/user and
   * deletes filepath while keeping file_id; without this guard that lone
   * file_id would route to an empty fetch and download nothing instead
   * of falling back to the preview-content blob. */
  const hasUsableRoute =
    (download?.filepath != null && download.filepath !== '') ||
    (download?.file_id != null &&
      download?.user != null &&
      isLocallyStoredSource(download?.source));
  const downloadOriginalFile = isPreviewOnlyArtifact(artifact.type) && hasUsableRoute;
  const { handleDownload: downloadAttachment } = useAttachmentLink({
    href: download?.filepath ?? '',
    filename: artifact.title ?? fileName,
    file_id: download?.file_id,
    user: download?.user,
    source: download?.source,
  });

  const markDownloaded = () => {
    setIsDownloaded(true);
    setTimeout(() => setIsDownloaded(false), 3000);
  };

  const downloadContent = () => {
    const content = currentCode ?? artifact.content ?? '';
    if (!content) {
      return;
    }
    const blob = new Blob([content], { type: 'text/plain' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
    markDownloaded();
  };

  const handleDownload = async (event: React.MouseEvent<HTMLButtonElement | HTMLDivElement>) => {
    try {
      if (downloadOriginalFile) {
        // Only flag success when a file was actually delivered; the
        // attachment helper swallows fetch errors (e.g. an expired
        // code-output URL or a 404 share download) and resolves either way.
        const downloaded = await downloadAttachment(event as React.MouseEvent<HTMLButtonElement>);
        if (downloaded) {
          markDownloaded();
        }
        return;
      }
      downloadContent();
    } catch (error) {
      console.error('Download failed:', error);
    }
  };

  const getIframe = () => previewRef?.current?.getClient()?.iframe ?? null;

  const handleExport = async (format: ArtifactExportFormat) => {
    if (exporting) {
      return;
    }
    setExporting(format);
    try {
      onShowPreview?.();
      const iframe = await waitForExporter(getIframe);
      const blob = await exportArtifact(iframe, format);
      triggerDownload(
        URL.createObjectURL(blob),
        exportFilename(artifact.title ?? fileName, format),
      );
      markDownloaded();
    } catch (error) {
      console.error('Artifact export failed:', error);
      showToast({ status: 'error', message: localize('com_ui_artifact_export_error') });
    } finally {
      setExporting(null);
    }
  };

  const iconClass = 'icon-md mr-2 text-text-secondary';
  const items: MenuItemProps[] = [
    {
      label: localize('com_ui_artifact_export_source'),
      onClick: handleDownload,
      icon: <FileCode className={iconClass} aria-hidden="true" />,
    },
    {
      label: localize('com_ui_artifact_export_png'),
      onClick: () => handleExport('png'),
      icon: <FileImage className={iconClass} aria-hidden="true" />,
      show: canExportVisual,
      disabled: exporting != null,
    },
    {
      label: localize('com_ui_artifact_export_pdf'),
      onClick: () => handleExport('pdf'),
      icon: <FileText className={iconClass} aria-hidden="true" />,
      show: canExportVisual,
      disabled: exporting != null,
    },
    {
      label: localize('com_ui_artifact_export_pptx'),
      onClick: () => handleExport('pptx'),
      icon: <Presentation className={iconClass} aria-hidden="true" />,
      show: canExportVisual,
      disabled: exporting != null,
    },
  ];

  let icon = <Download size={16} aria-hidden="true" />;
  if (exporting) {
    icon = <Spinner size={16} />;
  } else if (isDownloaded) {
    icon = <CircleCheckBig size={16} aria-hidden="true" />;
  }

  return (
    <DropdownPopup
      portal={true}
      menuId={menuId}
      focusLoop={true}
      unmountOnHide={true}
      isOpen={isOpen}
      setIsOpen={setIsOpen}
      trigger={
        <Ariakit.MenuButton
          aria-label={localize('com_ui_download_artifact')}
          aria-busy={exporting != null}
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-text-primary transition-colors hover:bg-surface-hover disabled:pointer-events-none disabled:opacity-50"
        >
          {icon}
        </Ariakit.MenuButton>
      }
      items={items}
    />
  );
};

export default DownloadArtifact;
