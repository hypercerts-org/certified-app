// Generated from @hypercerts-org/lexicon 2.1.0 by `pnpm guardrails:update`. Do not edit:
// guardrails/lexicon-limits.test.ts fails when it is out of date.

/**
 * The limits of every record field that has one, by record (NSID) or
 * definition (NSID#name): `maxLength` (UTF-8 bytes) and `maxGraphemes` for
 * strings, `accept` and `maxSize` for blobs, `maxItems` for arrays and `items`
 * for the limits of each one. `optional` marks a field the record may leave out.
 */
export const lexiconLimits = {
  "app.bsky.richtext.facet#tag": {
    "tag": {
      "maxLength": 640,
      "maxGraphemes": 64
    }
  },
  "app.certified.actor.organization": {
    "legalName": {
      "optional": true,
      "maxLength": 2560,
      "maxGraphemes": 256
    },
    "publicEmail": {
      "optional": true,
      "maxLength": 254
    },
    "organizationType": {
      "optional": true,
      "maxItems": 10,
      "items": {
        "maxLength": 128,
        "maxGraphemes": 100
      }
    },
    "additionalLocations": {
      "optional": true,
      "maxItems": 1000
    },
    "langs": {
      "optional": true,
      "maxItems": 3
    }
  },
  "app.certified.actor.organization#urlItem": {
    "url": {
      "maxLength": 10000,
      "maxGraphemes": 2048
    },
    "label": {
      "optional": true,
      "maxLength": 640,
      "maxGraphemes": 64
    }
  },
  "app.certified.actor.profile": {
    "displayName": {
      "optional": true,
      "maxLength": 640,
      "maxGraphemes": 64
    },
    "description": {
      "optional": true,
      "maxLength": 2560,
      "maxGraphemes": 256
    },
    "pronouns": {
      "optional": true,
      "maxLength": 200,
      "maxGraphemes": 20
    },
    "langs": {
      "optional": true,
      "maxItems": 3
    }
  },
  "app.certified.badge.award": {
    "note": {
      "optional": true,
      "maxLength": 500
    },
    "url": {
      "optional": true,
      "maxLength": 2048
    }
  },
  "app.certified.badge.definition": {
    "badgeType": {
      "maxLength": 100
    },
    "title": {
      "maxLength": 256
    },
    "icon": {
      "optional": true,
      "accept": [
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/svg+xml"
      ],
      "maxSize": 1048576
    },
    "description": {
      "optional": true,
      "maxLength": 5000,
      "maxGraphemes": 500
    },
    "allowedIssuers": {
      "optional": true,
      "maxItems": 100
    }
  },
  "app.certified.badge.response": {
    "weight": {
      "optional": true,
      "maxLength": 50
    }
  },
  "app.certified.defs#did": {
    "did": {
      "maxLength": 256
    }
  },
  "app.certified.link.evm": {
    "address": {
      "maxLength": 42
    }
  },
  "app.certified.link.evm#eip712Message": {
    "did": {
      "maxLength": 256
    },
    "evmAddress": {
      "maxLength": 42
    },
    "chainId": {
      "maxLength": 78
    },
    "timestamp": {
      "maxLength": 78
    },
    "nonce": {
      "maxLength": 78
    }
  },
  "app.certified.link.evm#eip712Proof": {
    "signature": {
      "maxLength": 132
    }
  },
  "app.certified.location": {
    "lpVersion": {
      "maxLength": 10
    },
    "srs": {
      "maxLength": 100
    },
    "locationType": {
      "maxLength": 20
    },
    "name": {
      "optional": true,
      "maxLength": 1000,
      "maxGraphemes": 100
    },
    "description": {
      "optional": true,
      "maxLength": 2000,
      "maxGraphemes": 500
    }
  },
  "app.certified.location#string": {
    "string": {
      "maxLength": 10000,
      "maxGraphemes": 1000
    }
  },
  "app.certified.signature.defs#createdVia": {
    "key": {
      "maxLength": 512
    }
  },
  "app.certified.signature.defs#inline": {
    "key": {
      "maxLength": 512
    }
  },
  "app.certified.signature.proof": {
    "note": {
      "optional": true,
      "maxLength": 500
    }
  },
  "org.hyperboards.board": {
    "contributorConfigs": {
      "optional": true,
      "maxItems": 1000
    }
  },
  "org.hyperboards.board#boardConfig": {
    "backgroundType": {
      "optional": true,
      "maxLength": 10
    },
    "backgroundIframeUrl": {
      "optional": true,
      "maxLength": 2048
    },
    "backgroundColor": {
      "optional": true,
      "maxLength": 20
    },
    "borderColor": {
      "optional": true,
      "maxLength": 20
    },
    "imageShape": {
      "optional": true,
      "maxLength": 20
    },
    "aspectRatio": {
      "optional": true,
      "maxLength": 10
    }
  },
  "org.hyperboards.board#contributorConfig": {
    "displayName": {
      "optional": true,
      "maxLength": 640,
      "maxGraphemes": 64
    },
    "hoverIframeUrl": {
      "optional": true,
      "maxLength": 2048
    },
    "url": {
      "optional": true,
      "maxLength": 2048
    }
  },
  "org.hyperboards.displayProfile": {
    "displayName": {
      "optional": true,
      "maxLength": 640,
      "maxGraphemes": 64
    },
    "hoverIframeUrl": {
      "optional": true,
      "maxLength": 2048
    },
    "url": {
      "optional": true,
      "maxLength": 2048
    }
  },
  "org.hypercerts.claim.activity": {
    "title": {
      "maxLength": 256
    },
    "shortDescription": {
      "maxLength": 3000,
      "maxGraphemes": 300
    },
    "langs": {
      "optional": true,
      "maxItems": 3
    },
    "locations": {
      "optional": true,
      "maxItems": 1000
    }
  },
  "org.hypercerts.claim.activity#contributor": {
    "contributionWeight": {
      "optional": true,
      "maxLength": 100
    }
  },
  "org.hypercerts.claim.activity#contributorIdentity": {
    "identity": {
      "maxLength": 1000,
      "maxGraphemes": 100
    }
  },
  "org.hypercerts.claim.activity#contributorRole": {
    "role": {
      "maxLength": 1000,
      "maxGraphemes": 100
    }
  },
  "org.hypercerts.claim.activity#workScopeString": {
    "scope": {
      "maxLength": 10000,
      "maxGraphemes": 1000
    }
  },
  "org.hypercerts.claim.contribution": {
    "role": {
      "optional": true,
      "maxLength": 100
    },
    "contributionDescription": {
      "optional": true,
      "maxLength": 10000,
      "maxGraphemes": 1000
    }
  },
  "org.hypercerts.claim.contributorInformation": {
    "identifier": {
      "optional": true,
      "maxLength": 2048
    },
    "displayName": {
      "optional": true,
      "maxLength": 100
    }
  },
  "org.hypercerts.claim.rights": {
    "rightsName": {
      "maxLength": 100
    },
    "rightsType": {
      "maxLength": 10
    },
    "rightsDescription": {
      "maxLength": 10000,
      "maxGraphemes": 1000
    }
  },
  "org.hypercerts.collection": {
    "type": {
      "optional": true,
      "maxLength": 64
    },
    "title": {
      "maxLength": 800,
      "maxGraphemes": 80
    },
    "shortDescription": {
      "optional": true,
      "maxLength": 3000,
      "maxGraphemes": 300
    },
    "langs": {
      "optional": true,
      "maxItems": 3
    },
    "items": {
      "optional": true,
      "maxItems": 1000
    },
    "tags": {
      "optional": true,
      "maxItems": 20
    }
  },
  "org.hypercerts.collection#item": {
    "itemWeight": {
      "optional": true,
      "maxLength": 100
    }
  },
  "org.hypercerts.context.acknowledgement": {
    "comment": {
      "optional": true,
      "maxLength": 10000,
      "maxGraphemes": 1000
    }
  },
  "org.hypercerts.context.attachment": {
    "subjects": {
      "optional": true,
      "maxItems": 100
    },
    "contentType": {
      "optional": true,
      "maxLength": 64
    },
    "content": {
      "optional": true,
      "maxItems": 100
    },
    "title": {
      "maxLength": 256
    },
    "shortDescription": {
      "optional": true,
      "maxLength": 3000,
      "maxGraphemes": 300
    },
    "langs": {
      "optional": true,
      "maxItems": 3
    },
    "tags": {
      "optional": true,
      "maxItems": 20
    }
  },
  "org.hypercerts.context.evaluation": {
    "evaluators": {
      "maxItems": 1000
    },
    "content": {
      "optional": true,
      "maxItems": 100
    },
    "measurements": {
      "optional": true,
      "maxItems": 100
    },
    "summary": {
      "maxLength": 5000,
      "maxGraphemes": 1000
    }
  },
  "org.hypercerts.context.evaluation#score": {
    "min": {
      "maxLength": 50
    },
    "max": {
      "maxLength": 50
    },
    "value": {
      "maxLength": 50
    }
  },
  "org.hypercerts.context.measurement": {
    "subjects": {
      "optional": true,
      "maxItems": 100
    },
    "metric": {
      "maxLength": 500
    },
    "unit": {
      "maxLength": 50
    },
    "value": {
      "maxLength": 500
    },
    "locations": {
      "optional": true,
      "maxItems": 100
    },
    "methodType": {
      "optional": true,
      "maxLength": 30
    },
    "evidenceURI": {
      "optional": true,
      "maxItems": 50
    },
    "measurers": {
      "optional": true,
      "maxItems": 100
    },
    "comment": {
      "optional": true,
      "maxLength": 3000,
      "maxGraphemes": 300
    }
  },
  "org.hypercerts.defs#descriptionString": {
    "value": {
      "maxLength": 250000,
      "maxGraphemes": 25000
    }
  },
  "org.hypercerts.defs#largeBlob": {
    "blob": {
      "accept": [
        "*/*"
      ],
      "maxSize": 104857600
    }
  },
  "org.hypercerts.defs#largeImage": {
    "image": {
      "accept": [
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp"
      ],
      "maxSize": 10485760
    }
  },
  "org.hypercerts.defs#smallBlob": {
    "blob": {
      "accept": [
        "*/*"
      ],
      "maxSize": 10485760
    }
  },
  "org.hypercerts.defs#smallImage": {
    "image": {
      "accept": [
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp"
      ],
      "maxSize": 5242880
    }
  },
  "org.hypercerts.defs#smallVideo": {
    "video": {
      "accept": [
        "video/mp4",
        "video/webm"
      ],
      "maxSize": 20971520
    }
  },
  "org.hypercerts.entity.feature": {
    "type": {
      "optional": true,
      "maxLength": 64
    },
    "title": {
      "maxLength": 800,
      "maxGraphemes": 80
    },
    "langs": {
      "optional": true,
      "maxItems": 3
    },
    "locations": {
      "optional": true,
      "maxItems": 1000
    },
    "tags": {
      "optional": true,
      "maxItems": 20
    },
    "sameAs": {
      "optional": true,
      "maxItems": 20
    }
  },
  "org.hypercerts.funding.receipt": {
    "type": {
      "optional": true,
      "maxLength": 50
    },
    "amount": {
      "optional": true,
      "maxLength": 50
    },
    "currency": {
      "optional": true,
      "maxLength": 10
    },
    "netAmount": {
      "optional": true,
      "maxLength": 50
    },
    "netCurrency": {
      "optional": true,
      "maxLength": 10
    },
    "paymentRail": {
      "optional": true,
      "maxLength": 50
    },
    "paymentNetwork": {
      "optional": true,
      "maxLength": 50
    },
    "transactionId": {
      "optional": true,
      "maxLength": 256
    },
    "notes": {
      "optional": true,
      "maxLength": 500
    }
  },
  "org.hypercerts.funding.receipt#text": {
    "value": {
      "maxLength": 2048
    }
  },
  "org.hypercerts.vocab.tag": {
    "key": {
      "maxLength": 120
    },
    "name": {
      "maxLength": 200
    },
    "category": {
      "maxLength": 50
    },
    "description": {
      "optional": true,
      "maxLength": 10000,
      "maxGraphemes": 1000
    },
    "broader": {
      "optional": true,
      "maxItems": 20
    },
    "status": {
      "maxLength": 20
    },
    "aliases": {
      "optional": true,
      "maxItems": 50,
      "items": {
        "maxLength": 200
      }
    },
    "sameAs": {
      "optional": true,
      "maxItems": 20
    }
  },
  "org.hypercerts.workscope.cel": {
    "expression": {
      "maxLength": 10000,
      "maxGraphemes": 5000
    },
    "usedTags": {
      "maxItems": 100
    },
    "version": {
      "maxLength": 16
    }
  },
  "org.hypercerts.workscope.tag": {
    "key": {
      "maxLength": 120
    },
    "name": {
      "maxLength": 200
    },
    "category": {
      "optional": true,
      "maxLength": 50
    },
    "description": {
      "optional": true,
      "maxLength": 10000,
      "maxGraphemes": 1000
    },
    "status": {
      "optional": true,
      "maxLength": 20
    },
    "aliases": {
      "optional": true,
      "maxItems": 50,
      "items": {
        "maxLength": 200
      }
    },
    "sameAs": {
      "optional": true,
      "maxItems": 20,
      "items": {
        "maxLength": 2048
      }
    }
  },
  "pub.leaflet.blocks.image": {
    "image": {
      "accept": [
        "image/*"
      ],
      "maxSize": 1000000
    }
  },
  "pub.leaflet.blocks.imageGallery#image": {
    "image": {
      "accept": [
        "image/*"
      ],
      "maxSize": 1000000
    }
  },
  "pub.leaflet.blocks.website": {
    "previewImage": {
      "optional": true,
      "accept": [
        "image/*"
      ],
      "maxSize": 1000000
    }
  }
} as const;
