# SPDX-License-Identifier: AGPL-3.0-only
Pod::Spec.new do |s|
  s.name           = 'CaptureStorage'
  s.version        = '1.0.0'
  s.summary        = 'Backup exclusion and file protection of the Dawwen capture directory'
  s.description    = 'Sets isExcludedFromBackup and NSFileProtectionCompleteUntilFirstUserAuthentication.'
  s.author         = 'Dawwen'
  s.homepage       = 'https://github.com/toctive-com/dawwen'
  s.license        = 'AGPL-3.0-only'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
end
