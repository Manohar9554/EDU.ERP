import Icon from './icons';

/**
 * Sortable table header button with clear accent-colored directional icon and ARIA sort state.
 */
export default function TableSortHeader({
  label,
  active = false,
  direction = 'asc',
  onSort,
  align = 'left',
  hint = '',
  className = '',
  title,
}) {
  const iconName = active ? (direction === 'desc' ? 'sortDesc' : 'sortAsc') : 'sort';
  const ariaSort = active ? (direction === 'desc' ? 'descending' : 'ascending') : 'none';
  const btnTitle =
    title ||
    (active
      ? `Sorted by ${label} (${direction === 'desc' ? 'descending' : 'ascending'}). Click to toggle.`
      : `Sort by ${label}`);

  return (
    <th
      scope="col"
      aria-sort={ariaSort}
      className={`${align === 'right' ? 'num' : ''} ${active ? 'is-sorted' : ''} ${className}`.trim()}
    >
      <button
        type="button"
        onClick={onSort}
        title={btnTitle}
        className={`erp-sort-btn ${align === 'right' ? 'is-right' : ''} ${active ? 'is-active' : ''}`.trim()}
      >
        <span>{label}</span>
        {active && hint ? <span className="erp-sort-meta">{hint}</span> : null}
        <Icon
          name={iconName}
          size={14}
          className={`erp-sort-icon ${active ? 'is-active' : ''}`.trim()}
        />
      </button>
    </th>
  );
}
