/**
 * Optional Bitbucket stretch adapter.
 * Disabled in this release pending shared team workspace compatibility verification.
 */
function getBitbucketStatus() {
  return {
    connected: false,
    status: 'not_connected',
    reason: 'Bitbucket PR analysis is disabled in this release; core scope covers Jira and Confluence.',
  };
}

module.exports = {
  getBitbucketStatus,
};
