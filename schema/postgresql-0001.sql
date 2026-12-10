CREATE TABLE users (
	id VARCHAR(36) NOT NULL,
	full_name VARCHAR(100) NOT NULL,
	email VARCHAR(254) NOT NULL,
	password_hash VARCHAR(256) NOT NULL,
	theme VARCHAR(10) NOT NULL,
	daily_minutes INTEGER NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	PRIMARY KEY (id)
);

CREATE UNIQUE INDEX ix_users_email ON users (email);

CREATE TABLE courses (
	id SERIAL NOT NULL,
	user_id VARCHAR(36),
	source_type VARCHAR(20) NOT NULL,
	source_id VARCHAR(128) NOT NULL,
	source_url VARCHAR(512) NOT NULL,
	title VARCHAR(300) NOT NULL,
	channel_title VARCHAR(200) NOT NULL,
	thumbnail_url VARCHAR(512) NOT NULL,
	is_demo BOOLEAN NOT NULL,
	daily_minutes INTEGER NOT NULL,
	total_duration_seconds INTEGER NOT NULL,
	status VARCHAR(20) NOT NULL,
	start_date DATE NOT NULL,
	created_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	updated_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_courses_user_id ON courses (user_id);

CREATE TABLE password_reset_tokens (
	id SERIAL NOT NULL,
	user_id VARCHAR(36) NOT NULL,
	token_hash VARCHAR(64) NOT NULL,
	expires_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
	used_at TIMESTAMP WITHOUT TIME ZONE,
	PRIMARY KEY (id),
	FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX ix_password_reset_tokens_token_hash ON password_reset_tokens (token_hash);

CREATE INDEX ix_password_reset_tokens_user_id ON password_reset_tokens (user_id);

CREATE TABLE videos (
	id SERIAL NOT NULL,
	course_id INTEGER NOT NULL,
	youtube_video_id VARCHAR(32) NOT NULL,
	position INTEGER NOT NULL,
	title VARCHAR(300) NOT NULL,
	thumbnail_url VARCHAR(512) NOT NULL,
	duration_seconds INTEGER NOT NULL,
	chapters_json TEXT NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(course_id) REFERENCES courses (id) ON DELETE CASCADE
);

CREATE INDEX ix_videos_course_id ON videos (course_id);

CREATE TABLE learning_sessions (
	id SERIAL NOT NULL,
	course_id INTEGER NOT NULL,
	video_id INTEGER NOT NULL,
	youtube_video_id VARCHAR(32) NOT NULL,
	day_number INTEGER NOT NULL,
	session_order INTEGER NOT NULL,
	video_title VARCHAR(300) NOT NULL,
	chapter_title VARCHAR(300),
	start_seconds INTEGER NOT NULL,
	end_seconds INTEGER NOT NULL,
	duration_seconds INTEGER NOT NULL,
	is_completed BOOLEAN NOT NULL,
	completed_at TIMESTAMP WITHOUT TIME ZONE,
	completed_date VARCHAR(10),
	notes VARCHAR(500) NOT NULL,
	PRIMARY KEY (id),
	FOREIGN KEY(course_id) REFERENCES courses (id) ON DELETE CASCADE,
	FOREIGN KEY(video_id) REFERENCES videos (id) ON DELETE CASCADE
);

CREATE INDEX ix_learning_sessions_completed_date ON learning_sessions (completed_date);

CREATE INDEX ix_learning_sessions_course_id ON learning_sessions (course_id);

CREATE INDEX ix_learning_sessions_day_number ON learning_sessions (day_number);

CREATE INDEX ix_learning_sessions_video_id ON learning_sessions (video_id);

