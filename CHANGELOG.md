# Excludarr Change History

<!-- version list -->

## v3.7.1 (2026-12-29)

### Bug Fixes

- **ui**: Ask to keep an active rule active after saving a change
  ([`900d2c0`](https://github.com/haijeploeg/excludarr/commit/900d2c02299c82522150c14b34daa4fbd4b6cc6e))

- **ui**: Count the library like the grace queue
  ([`8176240`](https://github.com/haijeploeg/excludarr/commit/817624052ed37f395abec648e5eb6d3a185605fc))


## v3.7.0 (2026-12-27)

### Bug Fixes

- **lists**: Create the feed key with the first list and name list errors
  ([`8314617`](https://github.com/haijeploeg/excludarr/commit/83146175b5584d38cba63416a0f1301cc1fd8ca4))

- **plex**: Do not warn about Leaving Soon titles that have no file
  ([`f6204dd`](https://github.com/haijeploeg/excludarr/commit/f6204dd11b733b64dc8781224802efa54a459f3b))

### Features

- **lists**: Create the feed key during setup
  ([`ef9b163`](https://github.com/haijeploeg/excludarr/commit/ef9b163f53dc44a892a3688f9b00b3f85ca627e0))

- **ui**: Search the grace queue, exceptions and activity
  ([`caf6db8`](https://github.com/haijeploeg/excludarr/commit/caf6db87554eabb89ce4708667571b9148375a18))

- **ui**: Show the running version in the menu
  ([`91c9f1d`](https://github.com/haijeploeg/excludarr/commit/91c9f1d53ed64d3fe8b91f94335fc7c075a22331))

### Testing

- **ui**: Keep the queue search test next to the other queue tests
  ([`540f487`](https://github.com/haijeploeg/excludarr/commit/540f487e115d11c11c2a4bdbd68f551bc9f80c20))


## v3.6.0 (2026-12-26)

### Bug Fixes

- **ui**: Keep the rule editor buttons on one line
  ([`1d5e466`](https://github.com/haijeploeg/excludarr/commit/1d5e4668e1336ce3e5338fa372f70e7d2b88bd6c))

### Features

- **ui**: Add a live Logs page and log every rule run and list refresh
  ([`1c8e875`](https://github.com/haijeploeg/excludarr/commit/1c8e875523b8b4b555d111eae1251e8e19e411e0))

- **ui**: Show the grace queue as posters and explain blocked titles
  ([`cacc3ea`](https://github.com/haijeploeg/excludarr/commit/cacc3ea3da85b0489a1b1f7e5ef7f598aed8059c))


## v3.5.0 (2026-12-26)

### Bug Fixes

- Report cleanup failures apart from failed actions and log every action
  ([`f675702`](https://github.com/haijeploeg/excludarr/commit/f675702d5ec8b697a484d8b989e170decb80ecdb))

### Features

- Support CSRF Protection when cleaning up Seerr requests
  ([`b4b141a`](https://github.com/haijeploeg/excludarr/commit/b4b141a7d28eb29ca054024365c0557f180b31dc))


## v3.4.0 (2026-12-25)

### Features

- **ui**: Act now on selected grace queue titles
  ([`2695633`](https://github.com/haijeploeg/excludarr/commit/2695633c8728f7bda914bb8e68182cd654acbade))


## v3.3.1 (2026-12-24)

### Bug Fixes

- **ui**: Place the Run now button inside the rule card
  ([`b15aca3`](https://github.com/haijeploeg/excludarr/commit/b15aca3c39cbca2ffac8acda85c8906188ee9eaa))


## v3.3.0 (2026-12-24)

### Features

- **ui**: Add a Run now button to rules
  ([`04cf681`](https://github.com/haijeploeg/excludarr/commit/04cf6816cf2bc0eacb710cb2d7851619afc87541))


## v3.2.0 (2026-12-24)

### Documentation

- Cover every installation method in the README
  ([`de95535`](https://github.com/haijeploeg/excludarr/commit/de95535298cc660fc4b8a3f742303784102cc5ef))

### Features

- **ui**: Add an Active checkbox to rules and split reclaimable space
  ([`af7bfed`](https://github.com/haijeploeg/excludarr/commit/af7bfed9cf4b53607fc057c4741bba30771da310))


## v3.1.0 (2026-12-24)

### Documentation

- Allow rebase next to the default merge commit
  ([`9ece186`](https://github.com/haijeploeg/excludarr/commit/9ece186ac2fb73c5a052e130c3f31d46fe4227b4))

- Merge every pull request with a merge commit
  ([`29853d6`](https://github.com/haijeploeg/excludarr/commit/29853d67f160567dd8708db36c66738e7154cb7a))

### Features

- **helm**: Publish a Helm chart
  ([`b08e36b`](https://github.com/haijeploeg/excludarr/commit/b08e36bbe4e615cd4c8424d722537044d32f9c01))

- **helm**: Support an HTTPRoute as an alternative to ingress
  ([`61e4e47`](https://github.com/haijeploeg/excludarr/commit/61e4e474e534c0f42b00ff434e40021bc55a646c))

- **web**: Add removed titles to Radarr and Sonarr again
  ([`09ce9bd`](https://github.com/haijeploeg/excludarr/commit/09ce9bd0916ead15bf62ebedea01862cbbf58bf7))


## v3.0.0 (2026-12-19)

### Build System

- **docker**: Hash-pin the build backend in its own stage
  ([`925ce9e`](https://github.com/haijeploeg/excludarr/commit/925ce9ec2e44169d6be1d31820b0374561e2a194))

### Documentation

- Describe the new design system and drop the Plex caveat
  ([`6a135a5`](https://github.com/haijeploeg/excludarr/commit/6a135a5cb2e68671fd77ae8556c9b61b5d0c500d))

- Lead the README with the web interface
  ([`5f3b9da`](https://github.com/haijeploeg/excludarr/commit/5f3b9da63c5e6921a606b24dbe1dd703203fb8f5))

- Show the web interface in the README
  ([`3ae8558`](https://github.com/haijeploeg/excludarr/commit/3ae8558b14296780bf083dfc288716107cf70fcf))

### Features

- Change the default port to 8484
  ([`30b51d1`](https://github.com/haijeploeg/excludarr/commit/30b51d1fb5eff28b67d5150e1f5f15b24862ef19))

- **web**: Add a stats page with freed space over time
  ([`4f5ca62`](https://github.com/haijeploeg/excludarr/commit/4f5ca62b8a54f7b236ade973625488eddadf8eb3))

- **web**: Add an overview page and restyle the interface
  ([`35a9e70`](https://github.com/haijeploeg/excludarr/commit/35a9e70d801ffc9710fb011fe67afcf33d378676))

- **web**: Group seasons per series and add search to the library
  ([`2ebd127`](https://github.com/haijeploeg/excludarr/commit/2ebd1271e30f7474f02d40451b45e1c17972fff4))

- **web**: Manage schedules in settings and show upcoming runs
  ([`33819f2`](https://github.com/haijeploeg/excludarr/commit/33819f2d9f2079157b0bf0fc30ca1e41db3ba3ca))

- **web**: Select several library titles and add exceptions at once
  ([`b63a571`](https://github.com/haijeploeg/excludarr/commit/b63a571dd572d1c4fcd76cd86ef1a16379cc53c1))

- **web**: Show library disk usage on the overview
  ([`a69f2a9`](https://github.com/haijeploeg/excludarr/commit/a69f2a92f4d15e736780034d2faba1f65da5f230))

- **web**: Show streaming services per title in the library
  ([`746c4f4`](https://github.com/haijeploeg/excludarr/commit/746c4f4166606f031234684ed40c05bd8d5ca6a8))

- **web**: Show streaming then and now in activity and bring titles back
  ([`11db7a3`](https://github.com/haijeploeg/excludarr/commit/11db7a3a21590189956052ec9f8fb76478d740fd))

- **web**: Show titles an exception protects in the library
  ([`342d5cc`](https://github.com/haijeploeg/excludarr/commit/342d5ccdccbbb35f393dc6550afcfaa4e0de6cfa))


## v2.11.2 (2026-12-19)

### Bug Fixes

- **docker**: Install dependencies from a hash-checked lock file
  ([`08b9063`](https://github.com/haijeploeg/excludarr/commit/08b9063a35ef7f255d80ea1ea33f649794889d66))

### Build System

- Resolve the lock file for Python 3.12 and newer
  ([`c165af6`](https://github.com/haijeploeg/excludarr/commit/c165af6c541960ef582f743115c0d2c2fd89d111))

### Continuous Integration

- Build the UI outside the release job and scan the image
  ([`d204044`](https://github.com/haijeploeg/excludarr/commit/d2040444283249dcf1180127aee8e5703def4866))

- Replace Dependabot with Renovate
  ([`21cf2e5`](https://github.com/haijeploeg/excludarr/commit/21cf2e58e9a65e5c554728c5249dc0769709ca9e))


## v2.11.1 (2026-12-19)

### Bug Fixes

- **docker**: Drop root, add a health check and keep the cron env file private
  ([`34ea932`](https://github.com/haijeploeg/excludarr/commit/34ea9320939b0cedbbbe69354bd21a221a4acfe5))

- **docker**: Write the health check in exec form
  ([`ad94d6a`](https://github.com/haijeploeg/excludarr/commit/ad94d6a7f705022d6ecf79bed5166d95b06d4009))

- **web**: Require a setup code and keep stored secrets out of connection tests
  ([`4ea1077`](https://github.com/haijeploeg/excludarr/commit/4ea1077a95ad5cc87575793ff6ef3d5a880e4152))

### Continuous Integration

- Integrate on develop and release from develop to main merges
  ([`5becc87`](https://github.com/haijeploeg/excludarr/commit/5becc87469ac1219b43b7e0f9965f68d1cdd4a8f))

- Set Dependabot target branch and commit prefix on the group
  ([`1082181`](https://github.com/haijeploeg/excludarr/commit/108218113b259e385fc9f7e96f42613720a628fa))


## v2.11.0 (2026-12-07)

### Bug Fixes

- Clearer in_list errors, fitting source choices and robust collections
  ([`a1ad656`](https://github.com/haijeploeg/excludarr/commit/a1ad6563c81585142d4d140053e10eaeb9935bf9))

- **conditions**: Keep in_list unknown for entries without a comparable id
  ([`3035ade`](https://github.com/haijeploeg/excludarr/commit/3035adedb9229cdcf99a74ecd889bcbc9a2ead2c))

### Documentation

- Add in_list design and implementation plan
  ([`229006a`](https://github.com/haijeploeg/excludarr/commit/229006a300542dc996a02677f2e45a39b1eb7ef3))

- Document in_list and TMDB collection sources
  ([`7295b51`](https://github.com/haijeploeg/excludarr/commit/7295b51e53047c2ab3d5a8f9699f43d1f82454da))

### Features

- **conditions**: Add in_list condition for list sources
  ([`e13dc87`](https://github.com/haijeploeg/excludarr/commit/e13dc8796f632fb31c551abe315f653cfafdc1d0))

- **lists**: Add TMDB collection sources and allow sources without feeds
  ([`a390fe7`](https://github.com/haijeploeg/excludarr/commit/a390fe7b2ec33da415193ed930a4a0b12f8aed18))

- **web**: Pick list sources in rules and add TMDB collections
  ([`26a993e`](https://github.com/haijeploeg/excludarr/commit/26a993e17da86467c4d5e1f8a20c1d3975260403))


## v2.10.0 (2026-12-07)

### Bug Fixes

- **notifications**: Keep tokens out of logs and redact delivered bodies
  ([`4dcc997`](https://github.com/haijeploeg/excludarr/commit/4dcc9975130f255eb49880783aebcb45df1d5f42))

### Documentation

- Add notifications design and implementation plan
  ([`2fc7fcc`](https://github.com/haijeploeg/excludarr/commit/2fc7fcc7e64f3bd6a3fdde11cb2586da3ddef3e1))

### Features

- **notifications**: Add notification channel config
  ([`76cf7f3`](https://github.com/haijeploeg/excludarr/commit/76cf7f3b244e3fcfa4f711ca298dc9f0548347f6))

- **notifications**: Add test command and endpoint
  ([`048ccd8`](https://github.com/haijeploeg/excludarr/commit/048ccd808364c3cbd4188787a20778788a72687c))

- **notifications**: Build and deliver run summaries
  ([`1c0646f`](https://github.com/haijeploeg/excludarr/commit/1c0646fa5d5711b3c120a0845ac2333fe5c84ecc))

- **notifications**: Notify on runs, rescues and list failures
  ([`9bc9733`](https://github.com/haijeploeg/excludarr/commit/9bc97336ba3649f5f925b1aa3cf8d8aa241bf7fd))

- **web**: Configure notifications in settings
  ([`290d1e2`](https://github.com/haijeploeg/excludarr/commit/290d1e2325d90152498c4beac0a1f12be5492bb7))


## v2.9.0 (2026-12-06)

### Features

- **cli**: Sort matches by release year
  ([`4fda708`](https://github.com/haijeploeg/excludarr/commit/4fda7085942f0de80c991d844330aed539846d3d))

- **web**: Sort library titles
  ([`8d6c091`](https://github.com/haijeploeg/excludarr/commit/8d6c091948d89504df17a88e39d6283e33f77546))


## v2.8.0 (2026-12-06)

### Bug Fixes

- **web**: Serve feeds to any host and keep config ownership on save
  ([`a9b6192`](https://github.com/haijeploeg/excludarr/commit/a9b61927f35f72c06666bf6ed1f1c79973961f77))

### Features

- **web**: Add browser interface for setup, rules, lists and exceptions
  ([`8615133`](https://github.com/haijeploeg/excludarr/commit/8615133ad2f0a17fa40bed3dca2e4489ce1a8f78))


## v2.7.2 (2026-12-06)

### Bug Fixes

- **deps**: Update croniter requirement from <7,>=6.0 to >=6.0,<8
  ([`71a1bee`](https://github.com/haijeploeg/excludarr/commit/71a1beef2eb63c7fedef6619991ff00928983410))


## v2.7.1 (2026-12-06)

### Bug Fixes

- **deps**: Update filelock requirement from <4,>=3.16 to >=3.16,<5
  ([`8ca899e`](https://github.com/haijeploeg/excludarr/commit/8ca899eb05ddaac7394e21eeb6d2a0c5d77873d0))


## v2.7.0 (2026-12-06)

### Features

- Keep watch history after Plex removes or re-adds an item
  ([`9a485a5`](https://github.com/haijeploeg/excludarr/commit/9a485a57cc79999741f654e17c5c7d17dbf7002a))

### Testing

- Describe the never-in-Plex case as intended
  ([`83d7e3e`](https://github.com/haijeploeg/excludarr/commit/83d7e3e67574adc6dc18a7a1f630b172e8cbd00b))


## v2.6.0 (2026-12-06)

### Bug Fixes

- **conditions**: Fully_watched_by waits for unaired episodes
  ([`6b7322f`](https://github.com/haijeploeg/excludarr/commit/6b7322f10813fd07b13056a8aa68a87d9201e946))

### Features

- Add fully_watched_by condition
  ([`41caab1`](https://github.com/haijeploeg/excludarr/commit/41caab1c15b9381a185c7a0c5e9710c5360226af))


## v2.5.1 (2026-12-06)

### Bug Fixes

- **conditions**: Fully_watched waits for unaired episodes
  ([`e7b79fd`](https://github.com/haijeploeg/excludarr/commit/e7b79fd424d69a3af171361c84d861187617cf31))


## v2.5.0 (2026-11-13)

### Features

- Add minimum streaming quality filters
  ([`2e3064c`](https://github.com/haijeploeg/excludarr/commit/2e3064cd5a0fefdd7ee8f9b7f8c7a2b0d6746481))


## v2.4.0 (2026-11-13)

### Features

- **plex**: Add seasons and episodes to the Leaving Soon collection
  ([`021a35e`](https://github.com/haijeploeg/excludarr/commit/021a35e6e8c6e34e06b7870f7917a9e4f18469f3))


## v2.3.0 (2026-11-13)

### Bug Fixes

- Make CLI tests color-safe and restore dev scenarios
  ([`fcc6892`](https://github.com/haijeploeg/excludarr/commit/fcc6892cfced93f3c74d0a0ed159a911e555dcdd))

### Features

- Add daemon scheduler and seeded development environment
  ([`8a7562b`](https://github.com/haijeploeg/excludarr/commit/8a7562ba6a04ce426359bbc06d82bf6a01b80ce4))


## v2.2.0 (2026-11-11)

### Features

- Add filtered list proxy for Radarr and Sonarr
  ([`6087b41`](https://github.com/haijeploeg/excludarr/commit/6087b4167a3071725dab0218061e03e67c79412b))


## v2.1.0 (2026-11-11)

### Continuous Integration

- Group all dependabot updates into one PR
  ([`afe8ea5`](https://github.com/haijeploeg/excludarr/commit/afe8ea578a37b6aad2c8a3f211d4dd27263fc53e))

- Only bump pip requirements when needed
  ([`664e18b`](https://github.com/haijeploeg/excludarr/commit/664e18bd83506848a095d97f8ec140d24406438b))

### Documentation

- Refresh README with demo and recipes
  ([`527c295`](https://github.com/haijeploeg/excludarr/commit/527c295d039b422205d4e96fed7e3286d902d807))

### Features

- **cli**: Add detailed reporting and preview outcome predictions
  ([`f4ec193`](https://github.com/haijeploeg/excludarr/commit/f4ec1936bf46e75375bf9544f42689abf01ef03e))

### Testing

- Compare --version against __version__
  ([`1007254`](https://github.com/haijeploeg/excludarr/commit/10072544183a58dddddaed864c02c3bf6fd4ee0a))


## v2.0.1 (2026-11-05)

### Bug Fixes

- **docker**: Bump python from 3.12-alpine to 3.15-alpine
  ([`6017924`](https://github.com/haijeploeg/excludarr/commit/60179244b412812ae66efa8cb92e623a3de7127c))


## v2.0.0 (2026-11-05)

### Bug Fixes

- Migrate justwatch api calls to simple-justwatch-python-api client
  ([`cae06b0`](https://github.com/haijeploeg/excludarr/commit/cae06b008f013e3d40a1d014d7629ad9267b1760))

- **config**: Substitute ${VAR} after YAML parsing
  ([`81e9bd1`](https://github.com/haijeploeg/excludarr/commit/81e9bd167f56c4ece01ffec257d183349f0dc0bd))

- **justwatch**: Replace removed REST endpoints with GraphQL
  ([`62edb09`](https://github.com/haijeploeg/excludarr/commit/62edb091f772efe4c763730570dbc0db6b8534b6))

### Build System

- Add Dockerfile to build a patched image on top of the published one
  ([`65595a7`](https://github.com/haijeploeg/excludarr/commit/65595a7e6e6a9bd1c8d3eadbfd0c46e7c3c9d60c))

### Chores

- Import excludarr v1.1.3 source from published docker image
  ([`efcdf92`](https://github.com/haijeploeg/excludarr/commit/efcdf92460622e8a5df78dda183bda6d330863e0))

- Track CLAUDE.md and superpowers docs
  ([`4987d14`](https://github.com/haijeploeg/excludarr/commit/4987d147d5e8dd11e3746d6d02206846fd7a0ddc))

### Continuous Integration

- Automate releases with python-semantic-release
  ([`b51b436`](https://github.com/haijeploeg/excludarr/commit/b51b436cd1741da153f0157c6126e0306966d741))

### Documentation

- Describe rebase-only merges for releases
  ([`ca0c990`](https://github.com/haijeploeg/excludarr/commit/ca0c9901ff93693bf85031733e8e6d62e9f435ff))

### Features

- V2 rewrite with YAML library rules engine
  ([`0cacba5`](https://github.com/haijeploeg/excludarr/commit/0cacba5b063e2b3c3183a964aff3adc159d2af10))

### Breaking Changes

- V1 CLI and configuration are replaced.


## 2.0.0 highlights

### Breaking

- Complete rewrite as a rule engine for Radarr/Sonarr (conditions, actions, `unless`).
- v1 YAML configs and the `radarr`/`sonarr` CLI commands are removed. See the README migration notes.
- The Docker image no longer generates its config from environment variables. Mount `/config`.

### Added

- Rules with `all`/`any`/`not` conditions over Radarr/Sonarr, JustWatch, Tautulli and Seerr data.
- Safety workflow: preview by default, grace queue, Plex "Leaving Soon" collection, rescue.
- SQLite storage for queue, exceptions, history and cache.
- Commands: `run`, `preview`, `queue`, `rescue`, `history`, `exceptions`, `providers`, `config`.
- Sonarr season and episode level rules, `keep_latest`, tags, monitor with search, import exclusions.

## 1.1.0

### Fixed

- Fix JustWatch API client. #1

# Prior Versions

- For previous change log see https://github.com/haijeploeg/excludarr/blob/main/CHANGELOG.md
