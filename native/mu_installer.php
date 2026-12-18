<?php
/**
 * Plugin Name:       Set {{TITLE}} MU-Plugin
 * Description:       On activation copies {{FILE}} into wp-content/mu-plugins (creates the folder if missing, overwrites the old copy), then deactivates and deletes itself. The MU-plugin stays.
 * Version:           1.0.0
 * Requires at least: {{REQUIRES_WP}}
 * Requires PHP:      7.2
 */

// Template: plugin_zip.py fills the {{…}} placeholders and zips it with payload.php.
defined( 'ABSPATH' ) || exit;

/**
 * Write the MU-plugin into the MU-plugins folder.
 *
 * @return true|string True on success, error message otherwise.
 */
function bs_set_mu_install() {
	// Base64 in payload.php: a plain copy has its own "Plugin Name:" header, and WordPress
	// could pick it as the plugin to activate after upload.
	$payload = include __DIR__ . '/payload.php';
	$content = is_array( $payload ) ? base64_decode( $payload['data'], true ) : false;
	if ( false === $content || hash( 'sha256', $content ) !== $payload['sha256'] ) {
		return 'Payload is missing or broken.';
	}

	$dir = defined( 'WPMU_PLUGIN_DIR' ) ? WPMU_PLUGIN_DIR : WP_CONTENT_DIR . '/mu-plugins';
	if ( ! is_dir( $dir ) && ! wp_mkdir_p( $dir ) ) {
		return 'Cannot create folder: ' . $dir;
	}
	if ( ! is_writable( $dir ) ) {
		return 'Folder is not writable: ' . $dir;
	}

	// Write to a temp file first, then rename, so a half-written MU-plugin never loads.
	$target = trailingslashit( $dir ) . basename( $payload['name'] );
	$tmp    = $target . '.tmp-' . wp_generate_password( 8, false );
	if ( strlen( $content ) !== @file_put_contents( $tmp, $content ) ) {
		@unlink( $tmp );
		return 'Cannot write file: ' . $tmp;
	}
	if ( ! @rename( $tmp, $target ) ) {
		@unlink( $tmp );
		return 'Cannot write file: ' . $target;
	}
	@chmod( $target, 0644 );

	if ( function_exists( 'opcache_invalidate' ) ) {
		@opcache_invalidate( $target, true );
	}
	return true;
}

register_activation_hook( __FILE__, function () {
	$result = bs_set_mu_install();
	if ( true !== $result ) {
		// Abort activation and show the reason (the installer stays, inactive).
		wp_die( esc_html( 'Set {{TITLE}} MU-Plugin: ' . $result ), 'Activation failed', array( 'back_link' => true ) );
	}
} );

// Runs after WordPress saved the plugin as active: deactivate and delete the installer.
add_action( 'activated_plugin', function ( $plugin, $network_wide ) {
	$self = plugin_basename( __FILE__ );
	if ( $plugin !== $self ) {
		return;
	}
	deactivate_plugins( $self, true, $network_wide );
	@unlink( __DIR__ . '/payload.php' );
	@unlink( __FILE__ );
	@rmdir( __DIR__ );
	wp_clean_plugins_cache( false );
}, 10, 2 );
