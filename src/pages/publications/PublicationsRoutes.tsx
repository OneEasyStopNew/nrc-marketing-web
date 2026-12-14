import type { ReactElement } from 'react';
import { Route, Routes } from 'react-router-dom';
import PublicationDetail from './PublicationDetail';
import PublicationsList from './PublicationsList';
import PublicationsPlanner from './PublicationsPlanner';
import PublishPost from './PublishPost';

/**
 * Publications on the real API (NRC-14, NRC-49): the list at /marketing/publications (GET
 * /publications), publishing one approved post at publish/:creativeId (a checked client post at
 * publish/client/:creativeId, API #99), and one publication with its
 * attempts at item/:publicationId. The publishing planner (calendar, several networks) at planner
 * is the next release: on sample data in the simulation, behind the "publishingPlanner" flag.
 */
export default function PublicationsRoutes(): ReactElement {
  return (
    <Routes>
      <Route path="publish/client/:creativeId" element={<PublishPost kind="client_creative" />} />
      <Route path="publish/:creativeId" element={<PublishPost />} />
      <Route path="item/:publicationId" element={<PublicationDetail />} />
      <Route path="planner/*" element={<PublicationsPlanner />} />
      <Route path="*" element={<PublicationsList />} />
    </Routes>
  );
}
