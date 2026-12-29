// no import/export in here, that makes these types global

/**
 * @typedef DatabaseModelFields
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 */

/**
 * @typedef Project
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {String} [shortId]
 * @property {String} name
 * @property {Array} [ops]
 * @property {Object} [settings]
 * @property {String} [visibility]
 * @property {Boolean} [temporary]
 * @property {Object} [ui]
 * @property {String} userId
 * @property {String} [updatedByUser]
 * @property {Object} [creator]
 * @property {Date} [published]
 * @property {Number} [exports]
 * @property {Array<Object>} [preloadAssets]
 * @property {String} [description]
 * @property {String} [opsHash]
 * @property {Number} [views]
 * @property {Array} [users]
 * @property {Array} [usersReadOnly]
 * @property {Array} [userOps]
 * @property {Array} [tags]
 * @property {Number} [cachedNumFavs]
 * @property {Number} [cachedNumComments]
 * @property {String} [cachedUsername]
 * @property {String} [cloneOf]
 * @property {String} [remixOf]
 * @property {Object} [statsAdmin]
 * @property {Object} [buildInfo]
 * @property {Object} [deployments]
 * @property {Array<Object>} [log]
 */

/**
 * @typedef User
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {String} username
 * @property {String} usernameLowercase
 * @property {Boolean} isAdmin
 * @property {Boolean} isStaff
 * @property {Boolean} [isHelper]
 * @property {String} [avatar]
 * @property {String} [profile_bio]
 * @property {String} [profile_website]
 * @property {String} [profile_twitter]
 * @property {String} [profile_mastodon]
 * @property {String} [profile_bluesky]
 * @property {String} [profile_facebook]
 * @property {String} [profile_linkedin]
 * @property {String} [profile_instagram]
 * @property {String} [profile_country]
 * @property {String} [profile_city]
 * @property {String} [profile_theme]
 * @property {String} [password]
 * @property {String} [email]
 * @property {Date} [lastLogin]
 * @property {Date} [lastSeen]
 * @property {Number} [logins]
 * @property {String} [signupIp]
 * @property {String} [salt]
 * @property {String} [hash]
 * @property {String} [bcryptHash]
 * @property {String} [lastProject]
 * @property {String} [passwordResetHash]
 * @property {Date} [passwordResetHashCreated]
 * @property {String} [emailConfirmHash]
 * @property {Date} [emailConfirmHashCreated]
 * @property {Boolean} [emailConfirmed]
 * @property {String} [previousEmail]
 * @property {String} [emailRevertHash]
 * @property {Date} [emailRevertHashCreated]
 * @property {Boolean} [registrationReminderSent]
 * @property {Boolean} [enabled]
 * @property {String} [gravatarHash]
 * @property {Object} [profile_patreon]
 * @property {Boolean} [newsletter]
 * @property {Boolean} [newsletter_meetup]
 * @property {Boolean} [newsletter_cologne]
 * @property {Number} [diskspaceMb]
 * @property {Object} [geo]
 * @property {Array} [recent]
 */

/**
 * @typedef ProjectVersion
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {string} projectId
 * @property {Date} projectUpdated
 * @property {Number} projectBackupCount
 * @property {Number} type
 * @property {Number} destination
 * @property {string} name
 * @property {string} title
 * @property {string} description
 * @property {string} zipFileName
 * @property {Array} ops
 * @property {string} userId
 * @property {string} userName
 * @property {string} sizeMb
 * @property {Number} numOps
 * @property {boolean} processing
 */

/**
 * @typedef ProjectFile
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {String} name
 * @property {String} fileName
 * @property {Number} size
 * @property {String} suffix
 * @property {String} type
 * @property {String} userId
 * @property {String} projectId
 * @property {String} referenceTo
 * @property {String} referenceType
 * @property {String} inProjectId
 * @property {String} inOpId
 * @property {Boolean} isLibraryFile
 * @property {String} cachebuster
 */

/**
 * @typedef Team
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {String} key
 * @property {String} name
 * @property {String} summary
 * @property {String} description
 * @property {("private"|"unlisted"|"public")} visibility
 * @property {String} color
 * @property {String} avatar
 * @property {Array<String>} namespaces
 * @property {Array<String>} extensions
 * @property {Array<String>} todoNamespaces
 * @property {User} creator
 * @property {User} owner
 * @property {Array<User>} members
 * @property {Array<User>} membersReadOnly
 * @property {Array<Project>} projects
 * @property {Array<Object>} log
 * @property {Date} published
 * @property {String} link
 * @property {String} thumbnail
 * @property {Boolean} featured
 */

/**
 * @typedef PatchList
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {String} shortId
 * @property {String} type
 * @property {String} key
 * @property {String} name
 * @property {String} summary
 * @property {String} description
 * @property {Number} sortPosition
 * @property {String} thumbnailProject
 * @property {String} visibility
 * @property {User} creator
 * @property {Array} members
 * @property {Array} membersReadOnly
 * @property {Array} projects
 * @property {Array} ops
 * @property {Array} teams
 * @property {Array} log
 * @property {Number} cachedNumFavs
 * @property {Date} published
 */

/**
 * @typedef Fav
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {"project"|"patchlist"} type
 * @property {PatchList} [patchlist]
 * @property {Project} [project]
 * @property {User} user
 */

/**
 * @typedef Follow
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {Object} follows
 * @property {Object} user
 */

/**
 * @typedef ActivityFeedEntry
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {String} actionKey
 * @property {String} topic
 * @property {String} delegateId
 * @property {String} type
 * @property {Object} initiator
 * @property {Object} recipient
 * @property {String} state
 * @property {String} referenceUrl
 * @property {String} referenceImg
 * @property {String} title
 * @property {String} description
 * @property {String} comment
 * @property {Array<String>} action
 * @property {String} resolution
 */

/**
 * @typedef DbErrorReport
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {String} [project]
 * @property {String} [user]
 * @property {String} [host]
 * @property {String} [username]
 * @property {Array} [log]
 * @property {Object} [browserInfo]
 * @property {String} [url]
 * @property {String} [platformVersion]
 * @property {String} [cablesUrl]
 * @property {String} [infoLanguage]
 * @property {String} [infoUserAgent]
 * @property {String} [opName]
 * @property {String} [errorLine]
 * @property {String} [glRenderer]
 * @property {String} [environment]
 * @property {String} [opTriggerStack]
 * @property {String} [title]
 * @property {String} [patchTitle]
 * @property {Array} [history]
 * @property {Object} [buildInfo]
 * @property {String} [view]
 */

/**
 * @typedef UserQuota
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {User} user
 * @property {String} key
 * @property {Number} usage
 * @property {Number} total
 * @property {String} reason
 */

/**
 * @typedef UserConnection
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {User} user
 * @property {String} type
 * @property {String} name
 * @property {String} host
 * @property {Date} lastUsed
 * @property {Date} revoked
 */

/**
 * @typedef UserSetting
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {User} user
 * @property {import("./index.js").UserSettings} settings
 */

/**
 * @typedef ApiKey
 * @property {String} [_id]
 * @property {Date} [created]
 * @property {Date} [updated]
 * @property {String} user
 * @property {String} comment
 * @property {String} key
 * @property {Date} lastLogin
 */

/**
 * @typedef {Record<String,{methods?: String, headers?: String, origin?: String, credentials?: String}>} ApiCorsConfig
 */
