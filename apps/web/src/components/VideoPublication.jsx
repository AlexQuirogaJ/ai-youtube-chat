const publicationFormat = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeZone: 'UTC' });

export default function VideoPublication({ publishedOn }) {
  if (!publishedOn) return null;
  return <time className="publication-date" dateTime={publishedOn}>
    {publicationFormat.format(new Date(publishedOn))}
  </time>;
}
