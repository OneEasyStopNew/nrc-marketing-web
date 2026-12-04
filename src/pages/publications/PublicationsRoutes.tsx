import type { ReactElement } from 'react';
import { Route, Routes } from 'react-router-dom';
import PublicationDetail from './PublicationDetail';
import PublicationsPage from './PublicationsPage';
import PublishPost from './PublishPost';

/**
 * /marketing/publications/publish/:creativeId (publish one approved post) and
 * /marketing/publications/item/:publicationId (one publication and its attempts) run on the real
 * API (NRC-14, NRC-49). The list and calendar at /marketing/publications stay on dummy data behind
 * the "publications" flag until the backend's list is wired into them.
 */
export default function PublicationsRoutes(): ReactElement {
  return (
    <Routes>
      <Route path="publish/:creativeId" element={<PublishPost />} />
      <Route path="item/:publicationId" element={<PublicationDetail />} />
      <Route path="*" element={<PublicationsPage />} />
    </Routes>
  );
}
