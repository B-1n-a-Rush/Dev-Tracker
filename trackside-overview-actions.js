/* Shared action groups for map overviews. Keep DOM and keyboard order in sync. */
(function () {
  'use strict';

  const primary = ['brief', 'follow', 'share'];
  const secondary = ['walking', 'coordination', 'construction', 'show-zone', 'fit-city', 'stops-csv', 'stops-shapefile'];

  function makeGroup(label, className) {
    const group = document.createElement('div');
    group.className = className;
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    return group;
  }

  function add(profile, action, control, option) {
    const subtitle = profile.querySelector('[data-overview-subtitle]');
    let row = subtitle.nextElementSibling;
    if (!row?.classList.contains('overview-actions')) {
      row = document.createElement('div');
      row.className = 'overview-actions';
      row.append(makeGroup('Overview actions', 'overview-actions-primary'),
        makeGroup('Additional overview tools', 'overview-actions-secondary'));
      subtitle.after(row);
    }

    const isPrimary = primary.includes(action);
    const order = isPrimary ? primary : secondary;
    const group = row.children[isPrimary ? 0 : 1];
    control.classList.add('overview-action');
    if (action === 'brief') {
      control.textContent = 'Open brief';
      control.setAttribute('aria-haspopup', 'dialog');
    }

    let item = control;
    if (option) {
      item = document.createElement('div');
      item.className = 'overview-action-with-option';
      item.append(control, option);
    }
    item.dataset.overviewAction = action;

    const current = group.querySelector('[data-overview-action="' + action + '"]');
    if (current) current.replaceWith(item);
    else {
      const next = Array.from(group.children).find(child =>
        order.indexOf(child.dataset.overviewAction) > order.indexOf(action));
      group.insertBefore(item, next ?? null);
    }
    return row;
  }

  window.TracksideOverviewActions = { add };
})();
