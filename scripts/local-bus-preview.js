// Loaded by the loopback preview only, before the Tracker captures its data API.
(function () {
  'use strict';

  if (location.hostname !== '127.0.0.1') return;
  const api = window.tracksideSupabase;
  const readOnly = async () => { throw Error('Shared saves are disabled in this local bus preview.'); };
  let pending;
  async function read(name) {
    const response = await fetch('/__preview/' + name, { cache: 'no-store' });
    if (!response.ok) throw Error('The local bus preview is unavailable.');
    return response.json();
  }
  async function getLocalBusNetwork(fingerprint) {
    if (!pending) pending = read('network').then(async network => {
      const importer = window.TracksideBusImport;
      importer.validate(network.data);
      if (await importer.digest(importer.canonical(network.data)) !== network.fingerprint) {
        throw Error('Invalid preview network fingerprint.');
      }
      return network;
    }).catch(error => { pending = null; throw error; });
    const version = await pending;
    if (version.fingerprint !== fingerprint) throw Error('Preview changed. Reload the Tracker.');
    return version;
  }
  async function listLocalBusNetworks() { return [await read('metadata')]; }
  window.tracksideSupabase = Object.freeze({ ...api, getLocalBusNetwork, listLocalBusNetworks,
    importLocalBusNetwork: readOnly, updateLocalBusNetwork: readOnly, syncLocalBusFindings: readOnly,
    saveSR2TSite: readOnly, saveCoordinationReview: readOnly });
})();
