import React, { useState, useContext, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useRoute } from '@react-navigation/native';
import ChatContext from '../contexts/ChatContext';
import AuthContext from '../contexts/AuthContext';
import { ENCRYPTION_CONFIG } from '../config';

const ChatScreen = () => {
  const [message, setMessage] = useState('');
  const [expiryOption, setExpiryOption] = useState(null);
  const [showExpiryOptions, setShowExpiryOptions] = useState(false);
  
  const route = useRoute();
  const { userId, username } = route.params;
  const flatListRef = useRef(null);
  
  const { user } = useContext(AuthContext);
  const { 
    chats, 
    activeChat, 
    setActiveChat, 
    sendMessage, 
    expireMessage, 
    loading 
  } = useContext(ChatContext);

  // Set active chat when screen opens
  useEffect(() => {
    setActiveChat(userId);
    
    return () => setActiveChat(null);
  }, [userId, setActiveChat]);

  const currentChat = chats[userId] || { messages: [] };
  
  const handleSend = async () => {
    if (message.trim() === '') return;
    
    try {
      await sendMessage(userId, message, expiryOption);
      setMessage('');
      // Reset expiry option to default after sending
      setExpiryOption(ENCRYPTION_CONFIG.DEFAULT_MESSAGE_EXPIRY);
    } catch (error) {
      console.error('Send message error:', error);
      // Error is handled in ChatContext
    }
  };
  
  const handleExpireMessage = (messageId) => {
    expireMessage(messageId, userId);
  };
  
  const renderMessage = ({ item }) => {
    const isOwnMessage = item.sender === user.id;
    
    // Check if message has expired
    const hasExpired = item.expiresAt && new Date(item.expiresAt) < new Date();
    
    if (hasExpired) return null;
    
    return (
      <View style={[
        styles.messageBubble,
        isOwnMessage ? styles.ownMessageBubble : styles.otherMessageBubble
      ]}>
        <Text style={styles.messageText}>{item.content}</Text>
        
        <View style={styles.messageFooter}>
          {item.verified && (
            <Icon name="check-circle" size={12} color="#4CAF50" style={styles.verifiedIcon} />
          )}
          
          <Text style={styles.timestamp}>
            {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </Text>
          
          {/* Show expiry indicator if applicable */}
          {item.expiresAt && (
            <Icon name="timer-sand" size={12} color="#FF9800" style={styles.expiryIcon} />
          )}
          
          {/* Show delete/expire option for own messages */}
          {isOwnMessage && (
            <TouchableOpacity 
              style={styles.expireButton}
              onPress={() => handleExpireMessage(item.id)}
            >
              <Icon name="delete" size={14} color="#F44336" />
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : null}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#4A90E2" />
          <Text style={styles.loadingText}>Establishing secure connection...</Text>
        </View>
      ) : (
        <>
          <FlatList
            ref={flatListRef}
            data={currentChat.messages}
            renderItem={renderMessage}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.messageList}
            onContentSizeChange={() => 
              flatListRef.current?.scrollToEnd({ animated: true })
            }
          />
          
          {showExpiryOptions && (
            <View style={styles.expiryOptionsContainer}>
              {ENCRYPTION_CONFIG.EXPIRY_OPTIONS.map((option) => (
                <TouchableOpacity
                  key={String(option.value)}
                  style={[
                    styles.expiryOption,
                    expiryOption === option.value && styles.selectedExpiryOption
                  ]}
                  onPress={() => {
                    setExpiryOption(option.value);
                    setShowExpiryOptions(false);
                  }}
                >
                  <Text style={styles.expiryOptionText}>{option.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          
          <View style={styles.inputContainer}>
            <TouchableOpacity
              style={styles.expiryButton}
              onPress={() => setShowExpiryOptions(!showExpiryOptions)}
            >
              <Icon name="timer-outline" size={24} color="#4A90E2" />
            </TouchableOpacity>
            
            <TextInput
              style={styles.input}
              value={message}
              onChangeText={setMessage}
              placeholder="Type a secure message..."
              multiline
            />
            
            <TouchableOpacity
              style={styles.sendButton}
              onPress={handleSend}
              disabled={message.trim() === ''}
            >
              <Icon name="send" size={24} color={message.trim() ? "#4A90E2" : "#B0BEC5"} />
            </TouchableOpacity>
          </View>
        </>
      )}
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  messageList: {
    padding: 10,
    paddingBottom: 20,
  },
  messageBubble: {
    maxWidth: '80%',
    padding: 12,
    borderRadius: 16,
    marginVertical: 5,
  },
  ownMessageBubble: {
    backgroundColor: '#DCF8C6',
    alignSelf: 'flex-end',
    borderBottomRightRadius: 4,
  },
  otherMessageBubble: {
    backgroundColor: 'white',
    alignSelf: 'flex-start',
    borderBottomLeftRadius: 4,
  },
  messageText: {
    fontSize: 16,
    color: '#333',
  },
  messageFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  timestamp: {
    fontSize: 10,
    color: '#999',
    marginLeft: 4,
  },
  verifiedIcon: {
    marginRight: 4,
  },
  expiryIcon: {
    marginLeft: 4,
  },
  expireButton: {
    marginLeft: 8,
    padding: 2,
  },
  inputContainer: {
    flexDirection: 'row',
    padding: 10,
    backgroundColor: 'white',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 20,
    paddingHorizontal: 15,
    paddingVertical: 8,
    maxHeight: 100,
    backgroundColor: '#F5F5F5',
  },
  sendButton: {
    marginLeft: 10,
    padding: 5,
  },
  expiryButton: {
    marginRight: 10,
    padding: 5,
  },
  expiryOptionsContainer: {
    backgroundColor: 'white',
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: '#e0e0e0',
  },
  expiryOption: {
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 5,
  },
  selectedExpiryOption: {
    backgroundColor: '#E3F2FD',
  },
  expiryOptionText: {
    fontSize: 14,
    color: '#333',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 10,
    color: '#4A90E2',
    fontSize: 16,
  },
});

export default ChatScreen;
