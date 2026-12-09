import { useSyncExternalStore } from 'react';
import { LayerChoices } from './LayerChoices';
import type { ExportBridge } from './types';

export function ExportDialog({ bridge }: { bridge: ExportBridge }) {
  const state = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot);
  const actions = bridge.actions;
  const selectedCount = state.layers.filter(layer => layer.checked).length;
  const tool = state.layers.find(layer => layer.id === state.toolLayer);
  const showFadedOption = state.scope === 'view' && state.hasFadedProjects &&
    state.layers.some(layer => layer.id === 'development_projects' && layer.checked);

  return (
    <div className="shape-react-window" data-react-export="true">
      <div className="shape-head">
        <div>
          <div className="eyebrow">GIS data download</div>
          <h2 id="shapeExportTitle">{tool ? 'Export tool results' : 'Export map data'}</h2>
          <p>{tool ? tool.title : 'Choose layers to download as standard shapefiles.'}</p>
          <button type="button" className="guide-inline guide-context" aria-haspopup="dialog" onClick={actions.help}>
            Help with shapefile exports
          </button>
        </div>
        <button type="button" className="land-button" id="shapeExportClose" aria-label="Close shapefile export" autoFocus onClick={actions.close}>×</button>
      </div>
      <div className="shape-body">
        <div className="shape-notice">
          The ZIP contains .shp, .shx, .dbf, .prj and .cpg files for each layer, in WGS84.
          Full attribute CSVs and a field-name guide are included. Mixed geometry is split into separate shapefiles.
        </div>
        {!tool && (
          <>
            <div className="land-actions">
              <button type="button" className="land-button" id="shapeExportAll" disabled={state.busy} onClick={actions.selectAll}>Select all available</button>
              <button type="button" className="land-button" id="shapeExportNone" disabled={state.busy} onClick={actions.clearSelection}>Clear selection</button>
              <button type="button" className="land-button" id="shapeExportRefresh" disabled={state.busy} onClick={actions.refresh}>Refresh available layers</button>
            </div>
            <LayerChoices state={state} actions={actions} />
          </>
        )}
        <p className="land-note">{tool ? 'Uses the current tool filters. ' : ''}Basemap imagery and private records are excluded.</p>
      </div>
      <div className="shape-footer">
        <p id="shapeExportMessage" role="status" aria-live="polite" data-error={state.error}>{state.message}</p>
        {!tool && (
          <div className="shape-scope">
            <label htmlFor="shapeExportScope">Export scope</label>
            <select id="shapeExportScope" value={state.scope} disabled={state.busy} onChange={event => actions.setScope(event.currentTarget.value as typeof state.scope)}>
              <option value="published">All published records</option>
              <option value="view">Current map view</option>
            </select>
            {state.scope === 'view' && <small>Enabled layers and active filters. Intersecting features are kept whole.</small>}
            {showFadedOption && (
              <>
                <label className="shape-faded-option">
                  <input type="checkbox" checked={state.includeFadedProjects} disabled={state.busy}
                    onChange={event => actions.setIncludeFadedProjects(event.currentTarget.checked)} />
                  Include surrounding projects
                </label>
                <small>Solid pins match this view. Faded pins are surrounding projects.</small>
              </>
            )}
          </div>
        )}
        <div className="shape-download-actions">
          <p className="shape-export-preview" role="status">{state.preview}</p>
          <button type="button" className="land-button shape-primary" id="shapeExportDownload" disabled={state.busy || selectedCount === 0} onClick={actions.download}>
            {state.busy ? 'Preparing download…' : 'Download shapefiles (.zip)'}
          </button>
        </div>
      </div>
    </div>
  );
}
