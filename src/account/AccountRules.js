/**
 * What the fields of the account forms must look like (registration, login, new password, username). The server
 * checks the same rules again (Account\Accounts).
 */
export class AccountRules {
	static MAX_USERNAME_SPECIALS = 4;

	/**
	 * @param {{ username: string, email: string, password: string, repeat: string, agree: boolean, age?: boolean, current: string, orEmail?: boolean }} input orEmail: the username may be an e-mail address instead (login)
	 * @return {Object<string, string>} one message per field that is not acceptable (empty: all good)
	 */
	static errors( { username, email, password, repeat, agree, age = true, current, orEmail = false } ) {
		const errors = {};
		const isEmail = ( text ) => text.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test( text );
		if ( orEmail && isEmail( username ) ) {
			// The login form takes the account's e-mail address in place of the username.
		} else if ( ! /^[A-Za-z0-9_-]{3,32}$/.test( username ) ) {
			errors.username = 'Use 3 to 32 letters, digits, "-" or "_".';
		} else if ( username.replace( /[^_-]/g, '' ).length > AccountRules.MAX_USERNAME_SPECIALS ) {
			errors.username = `Use at most ${ AccountRules.MAX_USERNAME_SPECIALS } of "-" and "_" together.`;
		}
		if ( ! isEmail( email ) ) {
			errors.email = 'Enter a valid e-mail address.';
		}
		const missing = [
			[ password.length >= 8, 'at least 8 characters' ],
			[ /[A-Z]/.test( password ), 'a capital letter' ],
			[ /[a-z]/.test( password ), 'a small letter' ],
			[ /[0-9]/.test( password ), 'a number' ],
			[ /[^A-Za-z0-9]/.test( password ), 'a special character' ],
		].filter( ( [ ok ] ) => ! ok ).map( ( [ , what ] ) => what );
		if ( missing.length > 0 || password.length > 128 ) {
			errors.password = missing.length > 0 ? `The password still needs: ${ missing.join( ', ' ) }.` : 'The password is at most 128 characters.';
		}
		if ( repeat !== password || repeat === '' ) {
			errors.repeat = 'The two passwords are not the same.';
		}
		if ( current === '' ) {
			errors.current = 'Enter your current password.';
		}
		if ( ! agree ) {
			errors.agree = 'You need to agree to the Terms and Conditions and the Privacy Policy.';
		}
		if ( ! age ) {
			errors.age = 'You need to be old enough to register.';
		}
		return errors;
	}
}
