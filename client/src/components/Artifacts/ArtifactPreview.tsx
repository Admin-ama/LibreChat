import React, { memo, useMemo, useContext, type MutableRefObject } from 'react';
import { ThemeContext, isDark } from '@librechat/client';
import { SandpackPreview, SandpackProvider } from '@codesandbox/sandpack-react/unstyled';
import type {
  SandpackProviderProps,
  SandpackPreviewRef,
} from '@codesandbox/sandpack-react/unstyled';
import type { SandpackStartupConfig } from '~/utils/artifacts';
import type { ArtifactFiles } from '~/common';
import { getSharedFiles, buildSandpackOptions } from '~/utils/artifacts';
import { injectArtifactExporter } from '~/utils/artifactExport';

export const ArtifactPreview = memo(function ({
  files,
  fileKey,
  template,
  sharedProps,
  previewRef,
  currentCode,
  transformCode,
  startupConfig,
}: {
  files: ArtifactFiles;
  fileKey: string;
  template: SandpackProviderProps['template'];
  sharedProps: Partial<SandpackProviderProps>;
  previewRef: MutableRefObject<SandpackPreviewRef>;
  currentCode?: string;
  transformCode?: (code: string) => string;
  startupConfig?: SandpackStartupConfig;
}) {
  const { theme } = useContext(ThemeContext);
  const isDarkMode = isDark(theme);
  const sharedFiles = useMemo(() => getSharedFiles(isDarkMode), [isDarkMode]);

  const artifactFiles = useMemo(() => {
    if (Object.keys(files).length === 0) {
      return files;
    }
    const code = currentCode ?? '';
    if (!code) {
      return files;
    }
    return {
      ...files,
      [fileKey]: { code: transformCode ? transformCode(code) : code },
    };
  }, [currentCode, files, fileKey, transformCode]);

  const options: SandpackProviderProps['options'] = useMemo(
    () => buildSandpackOptions(template, startupConfig),
    [startupConfig, template],
  );

  const sandboxFiles = useMemo(
    () =>
      injectArtifactExporter(
        { ...artifactFiles, ...sharedFiles },
        template,
      ) as SandpackProviderProps['files'],
    [artifactFiles, sharedFiles, template],
  );

  if (Object.keys(artifactFiles).length === 0) {
    return null;
  }

  return (
    <SandpackProvider files={sandboxFiles} options={options} {...sharedProps} template={template}>
      <SandpackPreview
        showOpenInCodeSandbox={false}
        showRefreshButton={false}
        tabIndex={0}
        ref={previewRef}
      />
    </SandpackProvider>
  );
});
