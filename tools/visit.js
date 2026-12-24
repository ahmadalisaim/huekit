import {recordToolVisit} from './discovery.js'
// Record the tool ID only, never data about a document. Preloaded handoff frames
// are deliberately excluded; desktop records the tool when it becomes active.
if(window.top===window){const id=location.pathname.match(/\/tools\/([a-z0-9-]+)(?:\/|$)/)?.[1];if(id)recordToolVisit(id)}
