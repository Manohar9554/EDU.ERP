/**
 * One page header for every role: eyebrow, title, description, actions.
 * Keeps hierarchy identical across Admin, Faculty, HOD and Student.
 */
export default function PageHeader({
  eyebrow,
  title,
  description,
  actions = null,
  titleId,
  children = null,
  className = '',
}) {
  return (
    <header className={`erp-page-header ${className}`.trim()}>
      <div className="erp-page-header__title-group">
        {eyebrow ? <p className="erp-eyebrow">{eyebrow}</p> : null}
        <h1 id={titleId} className="erp-page-title">
          {title}
        </h1>
        {description ? <p className="erp-page-meta">{description}</p> : null}
        {children}
      </div>
      {actions ? <div className="erp-page-actions">{actions}</div> : null}
    </header>
  );
}
