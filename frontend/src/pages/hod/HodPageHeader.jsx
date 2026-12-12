export default function HodPageHeader({
  eyebrow = 'Department workspace',
  title,
  description,
  actions = null,
  titleId,
}) {
  return (
    <header className="erp-page-header hod-page-header">
      <div className="erp-page-header__title-group">
        <p className="erp-eyebrow">{eyebrow}</p>
        <h1 id={titleId} className="erp-page-title">
          {title}
        </h1>
        {description ? <p className="erp-page-meta">{description}</p> : null}
      </div>
      {actions ? <div className="erp-page-actions">{actions}</div> : null}
    </header>
  );
}
